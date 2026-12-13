"""Lupia's local PAdES checker. No certificate discovery or document uploads."""
import asyncio
import base64
from dataclasses import replace
from datetime import datetime, timezone
import hashlib
import io
import json
import logging
import sys
from pathlib import Path
from urllib.parse import urlsplit

import aiohttp
from asn1crypto import crl, ocsp
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.ades.report import AdESStatus
from pyhanko.sign.validation import ades
from pyhanko.sign.validation.pdf_embedded import report_seed_value_validation
from pyhanko.sign.validation.policy_decl import (
    CertificateFetchingRule, LocalKnowledge, PdfSignatureValidationSpec,
    RevinfoOnlineFetchingRule, RevocationInfoGatheringSpec, SignatureValidationSpec,
)
from pyhanko.sign.validation.qualified.assess import QualificationAssessor
from pyhanko.sign.validation.qualified.tsp import QcCertType, TSPTrustManager
from pyhanko.sign.validation.report.tools import generate_report
from pyhanko.sign.validation.status import PdfSignatureStatus, SignatureCoverageLevel
from pyhanko_certvalidator.context import CertValidationPolicySpec
from pyhanko_certvalidator.fetchers.aiohttp_fetchers import AIOHttpFetcherBackend
from pyhanko_certvalidator.policy_decl import CertRevTrustPolicy, REQUIRE_REVINFO
from pyhanko_certvalidator.revinfo.archival import CRLContainer, OCSPContainer

import lists


class Requests:
    """Collect missing evidence requests. Only the desktop UI may send them."""
    def __init__(self):
        self.pending = {}

    def record(self, url, data=None):
        target = urlsplit(url)
        if (len(self.pending) < 16 and len(url) <= 2048 and target.scheme in ('http', 'https')
                and target.hostname and not target.username and not target.port and not target.fragment):
            payload = base64.b64encode(data).decode() if data else None
            self.pending[url, payload] = dict(url=url, ocsp=payload)
        raise aiohttp.ClientConnectionError('Offline validation')

    def get(self, url, **kwargs):
        self.record(url)

    def post(self, url, data, **kwargs):
        self.record(url, data)


def specification(trust, requests, proofs):
    known = LocalKnowledge(known_certs=[ca.certificate for ca in trust.known_certificate_authorities])
    for proof in proofs:
        raw = base64.b64decode(proof['body'], validate=True)
        if proof['kind'] == 'OCSP':
            known.known_ocsps.extend(OCSPContainer.load_multi(ocsp.OCSPResponse.load(raw, strict=True)))
        else:
            known.known_crls.append(CRLContainer(crl_data=crl.CertificateList.load(raw, strict=True)))
    return PdfSignatureValidationSpec(SignatureValidationSpec(
        cert_validation_policy=CertValidationPolicySpec(
            trust_manager=TSPTrustManager(trust),
            revinfo_policy=CertRevTrustPolicy(REQUIRE_REVINFO),
        ),
        local_knowledge=known,
        revinfo_gathering_policy=RevocationInfoGatheringSpec(
            online_fetching_rule=(RevinfoOnlineFetchingRule.NO_HISTORICAL_FETCH if requests
                                  else RevinfoOnlineFetchingRule.LOCAL_ONLY),
            fetcher_backend=AIOHttpFetcherBackend(session=requests or Requests()),
            certificate_fetching_rule=CertificateFetchingRule.NEVER_FETCH,
        ),
    ))


def qualification(trust, status, best_time):
    assessor = QualificationAssessor(trust)
    path = status.validation_path
    issued = status.signing_cert.not_valid_before
    at_issue = assessor.check_entity_cert_qualified(path, issued)
    at_time = assessor.check_entity_cert_qualified(path, best_time)
    if not (at_issue.service_definition and at_time.service_definition
            and at_issue.status.qualified and at_time.status.qualified
            and at_issue.status.qc_type == at_time.status.qc_type):
        return None
    kind = {QcCertType.QC_ESIGN: 'signature', QcCertType.QC_ESEAL: 'seal'}.get(at_time.status.qc_type)
    if not kind:
        return None
    return dict(kind=kind, qscd=at_issue.status.qc_key_security.is_qscd and at_time.status.qc_key_security.is_qscd,
                service=at_time.service_definition.base_info.service_name)


async def validate_pdf(sig, spec, archived):
    # LTA requires an evidence record. A basic PDF signature may have no
    # timestamp at all. Never turn its self-reported time into proof.
    timed = any(a['type'].native == 'signature_time_stamp_token' for a in sig.signer_info['unsigned_attrs'])
    if archived:
        result = await ades.ades_lta_validation(sig, spec)
    else:
        sig.compute_integrity_info()
        validation_spec = spec.signature_validation_spec
        knowledge = validation_spec.local_knowledge
        for extra in (ades._dss_to_local_knowledge(sig.reader), ades._adobe_revinfo_archival_to_local_knowledge(sig)):
            knowledge.known_ocsps.extend(extra.known_ocsps)
            knowledge.known_crls.extend(extra.known_crls)
            knowledge.known_certs.extend(extra.known_certs)
        validate = ades.ades_with_time_validation if timed else ades.ades_basic_validation
        result = await validate(sig.signed_data, validation_spec, raw_digest=sig.compute_digest(),
                                extra_status_kwargs=sig.summarise_integrity_info() if timed else None,
                                status_cls=PdfSignatureStatus)
        # pyHanko 0.38 returns the CMS status for a successful basic check,
        # even with status_cls set. Keep the separately verified PDF coverage.
        if not timed and result.api_status:
            attrs = {**vars(result.api_status), **sig.summarise_integrity_info()}
            result = replace(result, api_status=PdfSignatureStatus(**attrs))

    return result


async def inspect_signature(sig, trust, proofs):
    archived = any(t.signed_revision > sig.signed_revision for t in sig.reader.embedded_timestamp_signatures)
    # A failed online fetch in certvalidator can obscure an already embedded
    # OCSP response. Only the local-only pass determines the verdict.
    result = await validate_pdf(sig, specification(trust, None, proofs), archived)
    requests = Requests()
    if result.ades_subindic.status == AdESStatus.INDETERMINATE:
        try:
            await validate_pdf(sig, specification(trust, requests, proofs), archived)
        except Exception:
            pass  # Discovery is optional. Preserve the actual result.
    status = result.api_status
    outcome = result.ades_subindic.status
    code = result.ades_subindic.standard_name
    timestamp = status.timestamp_validity if status else None
    timestamp_time = timestamp.timestamp.isoformat() if timestamp and timestamp.trusted and timestamp.valid else None
    archive = getattr(result, 'oldest_evidence_record_timestamp', None)
    if archived and not archive and outcome == AdESStatus.PASSED:
        outcome, code = AdESStatus.INDETERMINATE, 'ARCHIVE_UNCONFIRMED'
    qualified = None
    if outcome == AdESStatus.PASSED:
        if not (status and status.intact and status.valid and status.validation_path
                and status.coverage in (SignatureCoverageLevel.ENTIRE_FILE,
                                        SignatureCoverageLevel.ENTIRE_REVISION)
                and status.docmdp_ok and status.seed_value_ok
                and not report_seed_value_validation(sig, status.validation_path, bool(timestamp_time))['seed_value_constraint_error']):
            outcome, code = AdESStatus.INDETERMINATE, 'PDF_CONSTRAINTS'
        else:
            qualified = qualification(trust, status, getattr(result, 'best_signature_time', status.validation_time))
    xml = None
    if status and outcome == result.ades_subindic.status:
        try:
            xml = generate_report(sig, result)
        except Exception:
            pass  # Some format failures do not have enough data for a report.
    subject = sig.signer_cert.subject.native
    return dict(outcome=outcome.name, code=code, qualification=qualified,
                fingerprint=sig.signer_cert.sha256.hex().upper(),
                name=subject.get('pseudonym') or subject.get('common_name') or subject.get('organization_name') or '',
                pseudonym=bool(subject.get('pseudonym')),
                previous=sig.coverage == SignatureCoverageLevel.ENTIRE_REVISION,
                timestamp=timestamp_time, archive=archive.isoformat() if archive else None,
                xml=xml, pending=list(requests.pending.values()) if outcome == AdESStatus.INDETERMINATE else [])


async def check(pdf, trust, proofs):
    reader = PdfFileReader(io.BytesIO(pdf), strict=True)
    signatures = reader.embedded_regular_signatures
    if not 1 <= len(signatures) <= 32:
        raise ValueError('Unsupported number of signatures')
    rows = []
    for sig in signatures:
        try:
            rows.append(await inspect_signature(sig, trust, proofs))
        except Exception:
            rows.append(dict(outcome='INDETERMINATE', code='UNSUPPORTED', pending=[]))
    return dict(sha256=hashlib.sha256(pdf).hexdigest(), signatures=rows,
                checkedAt=datetime.now(timezone.utc).isoformat())


def offline(event, args):
    if event in ('socket.connect', 'socket.getaddrinfo', 'socket.sendto'):
        raise PermissionError('Network disabled for PDF validation')


async def run(mode, directory):
    if mode == 'update':
        return dict(lists=await lists.update(directory))
    if mode != 'verify':
        raise ValueError('Unknown mode')
    sys.addaudithook(offline)
    # Drain the bounded pipe even on a first run with no cached lists.
    proofs = json.loads(sys.stdin.buffer.readline(12 * 1024 * 1024 + 1))
    pdf = sys.stdin.buffer.read()
    try:
        trust, summary = await lists.registry(directory)
    except Exception:
        return dict(error='lists')
    if not summary['loaded']:
        return dict(error='lists', lists=summary)
    return dict(lists=summary, **await check(pdf, trust, proofs))


if __name__ == '__main__':
    logging.disable()
    try:
        response = asyncio.run(run(sys.argv[1], Path(sys.argv[2])))
    except Exception:
        response = dict(error='update' if sys.argv[1] == 'update' else 'document')
    print(json.dumps(response, ensure_ascii=True))
