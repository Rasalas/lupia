"""Ephemeral test credentials and service metadata, never production anchors."""
import asyncio
import base64
import io
import logging
import unittest
from unittest.mock import patch
from datetime import datetime, timezone, timedelta
from xml.etree import ElementTree

from asn1crypto import x509 as asn1, keys
from cryptography import x509
from cryptography.x509 import ocsp
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import rsa
from pyhanko.pdf_utils.generic import StreamObject
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.writer import PdfFileWriter, PageObject
from pyhanko.sign import signers
from pyhanko.sign.timestamps import DummyTimeStamper
from pyhanko.sign.validation.qualified import tsp
from pyhanko_certvalidator.registry import SimpleCertificateStore

import validate
import lists


def key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def private(k):
    return keys.PrivateKeyInfo.load(k.private_bytes(ser.Encoding.DER, ser.PrivateFormat.PKCS8, ser.NoEncryption()))


now = datetime.now(timezone.utc)
day = timedelta(days=1)
issuer = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, 'Test CA')])
ca_key = key()


def cert(k, name, serial, tsa=False, use_ocsp=False):
    ca = k == ca_key
    builder = (x509.CertificateBuilder().serial_number(serial).public_key(k.public_key())
        .subject_name(x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, name)]))
        .issuer_name(issuer).not_valid_before(now-day).not_valid_after(now+day)
        .add_extension(x509.BasicConstraints(ca, None), True)
        .add_extension(x509.KeyUsage(not ca, not ca, False, False, False, ca, ca, False, False), True))
    if tsa:
        builder = builder.add_extension(x509.ExtendedKeyUsage([x509.ExtendedKeyUsageOID.TIME_STAMPING]),True)
    if use_ocsp:
        responder = x509.AccessDescription(x509.AuthorityInformationAccessOID.OCSP,
                                           x509.UniformResourceIdentifier('https://ocsp.example.org'))
        builder = builder.add_extension(x509.AuthorityInformationAccess([responder]),False)
    elif not ca:
        uri = x509.UniformResourceIdentifier('https://crl.example.org/test.crl')
        builder = builder.add_extension(x509.CRLDistributionPoints([x509.DistributionPoint([uri],None,None,None)]),False)
    return asn1.Certificate.load(builder.sign(ca_key,hashes.SHA256()).public_bytes(ser.Encoding.DER))


root = cert(ca_key,'Test CA',1)
signing_key = key()
signing = cert(signing_key,'Test signer',2)
tsa_key = key()
tsa = cert(tsa_key,'Test TSA',3,True)


def registry(seal=False, device=True, start=now-2*day):
    registry = tsp.TSPRegistry()
    info = tsp.BaseServiceInformation(tsp.CA_QC_URI,'Test provider',start,None,(root,),frozenset(),frozenset())
    q = tsp.Qualifier
    rules = frozenset([q.QC_STATEMENT, q.FOR_ESEAL if seal else q.FOR_ESIG, q.WITH_QSCD if device else q.NO_QSCD])
    criteria = tsp.CriteriaList(tsp.CriteriaCombination.ALL,frozenset())
    registry.register_ca(tsp.CAServiceInformation(info,frozenset([tsp.Qualification(rules,criteria)]),None))
    ts_info = tsp.BaseServiceInformation(tsp.QTST_URI,'Test TSA',start,None,(tsa,),frozenset(),frozenset())
    registry.register_tst(tsp.QTSTServiceInformation(ts_info,frozenset()))
    return registry


def proof(revoked=False):
    builder = (x509.CertificateRevocationListBuilder().issuer_name(issuer)
        .last_update(now-timedelta(minutes=2)).next_update(now+day))
    if revoked:
        builder = builder.add_revoked_certificate(x509.RevokedCertificateBuilder()
            .serial_number(2).revocation_date(now-timedelta(hours=2)).build())
    raw = builder.sign(ca_key,hashes.SHA256()).public_bytes(ser.Encoding.DER)
    return dict(body=base64.b64encode(raw).decode(),kind='CRL')


def document(timestamp=False, certificate=signing):
    writer = PdfFileWriter()
    writer.insert_page(PageObject(writer.add_object(StreamObject(stream_data=b'% SAMPLE')), (0,0,500,500)))
    buf = io.BytesIO()
    writer.write(buf)
    buf.seek(0)
    return signers.sign_pdf(
        IncrementalPdfFileWriter(buf), signers.PdfSignatureMetadata(field_name='Sig'),
        signer=signers.SimpleSigner(certificate,private(signing_key),SimpleCertificateStore()),
        timestamper=DummyTimeStamper(tsa,private(tsa_key)) if timestamp else None,
    ).getvalue()


class ValidationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        logging.disable()
        cls.pdf = document()

    def verify(self, trust, proofs, pdf=None):
        sig = validate.PdfFileReader(io.BytesIO(pdf or self.pdf)).embedded_regular_signatures[0]
        return asyncio.run(validate.inspect_signature(sig,trust,proofs))

    def test_qualified_service_and_key(self):
        for seal, device in [(False,True),(True,True),(False,False)]:
            row = self.verify(registry(seal,device),[proof()])
            self.assertEqual(row['outcome'],'PASSED',row['code'])
            self.assertEqual(row['qualification']['kind'],'seal' if seal else 'signature')
            self.assertEqual(row['qualification']['qscd'],device)
            self.assertTrue(ElementTree.fromstring(row['xml']).tag.endswith('ValidationReport'))

    def test_time_and_status(self):
        row = self.verify(registry(),[proof()],document(timestamp=True))
        self.assertIsNotNone(row['timestamp'],row['code'])
        row = self.verify(registry(start=now-timedelta(hours=1)),[proof()])
        self.assertIsNone(row['qualification'])
        row = self.verify(registry(),[proof(True)])
        self.assertNotEqual(row['outcome'],'PASSED')
        self.assertIsNone(row['qualification'])

    def test_offline(self):
        row = self.verify(registry(),[])
        self.assertEqual(row['outcome'],'INDETERMINATE')
        self.assertEqual(row['pending'],[dict(url='https://crl.example.org/test.crl',ocsp=None)])
        row = self.verify(tsp.TSPRegistry(),[proof()])
        self.assertIsNone(row['qualification'])

    def test_document_timestamp(self):
        stamper = signers.PdfTimeStamper(DummyTimeStamper(tsa,private(tsa_key)))
        doc = stamper.timestamp_pdf(IncrementalPdfFileWriter(io.BytesIO(document(True))),'sha256').getvalue()
        row = self.verify(registry(),[proof()],doc)
        self.assertEqual(row['outcome'],'PASSED',row['code'])
        self.assertIsNotNone(row['archive'])
        self.assertTrue(row['previous'])
        self.assertTrue(ElementTree.fromstring(row['xml']).tag.endswith('ValidationReport'))

    def test_ocsp_request_and_response(self):
        signer = cert(signing_key,'OCSP signer',4,use_ocsp=True)
        doc = document(certificate=signer)
        row = self.verify(registry(),[],doc)
        self.assertEqual(row['outcome'],'INDETERMINATE')
        request, = row['pending']
        self.assertEqual(request['url'],'https://ocsp.example.org')
        self.assertEqual(ocsp.load_der_ocsp_request(base64.b64decode(request['ocsp'])).serial_number,4)
        ca = x509.load_der_x509_certificate(root.dump())
        response = (ocsp.OCSPResponseBuilder()
            .add_response(x509.load_der_x509_certificate(signer.dump()),ca,hashes.SHA256(),
                          ocsp.OCSPCertStatus.GOOD,now-timedelta(minutes=2),now+day,None,None)
            .responder_id(ocsp.OCSPResponderEncoding.HASH,ca)
            .sign(ca_key,hashes.SHA256()).public_bytes(ser.Encoding.DER))
        proof = dict(kind='OCSP',body=base64.b64encode(response).decode())
        self.assertEqual(self.verify(registry(),[proof],doc)['outcome'],'PASSED')
        self.assertNotEqual(self.verify(registry(),[proof])['outcome'],'PASSED')

    def test_list_signature_and_dates(self):
        xml = f"""<TrustServiceStatusList xmlns="http://uri.etsi.org/02231/v2#">
          <SchemeInformation><SchemeTerritory>DE</SchemeTerritory><TSLSequenceNumber>11</TSLSequenceNumber>
          <ListIssueDateTime>{(now-day).isoformat()}</ListIssueDateTime>
          <NextUpdate><dateTime>{(now+day).isoformat()}</dateTime></NextUpdate></SchemeInformation>
          </TrustServiceStatusList>""".encode()
        with self.assertRaises(Exception):
            lists.verified(xml, [root], 'DE')
        with patch.object(lists.eu, '_validate_and_extract_tl_data_multiple_certs', return_value=xml) as verify:
            self.assertEqual(lists.verified(xml, [root], 'DE')[1], 11)
            with self.assertRaisesRegex(ValueError,'territory'):
                lists.verified(xml, [root], 'FR')
            verify.return_value = xml.replace((now+day).isoformat().encode(), now.isoformat().encode())
            with self.assertRaisesRegex(ValueError,'current'):
                lists.verified(xml, [root], 'DE')

    def test_modified_bytes(self):
        self.assertIn(b'SAMPLE',self.pdf)
        row = self.verify(registry(),[proof()],self.pdf.replace(b'SAMPLE',b'MODIFY'))
        self.assertEqual(row['outcome'],'FAILED')
        self.assertIsNone(row['qualification'])
