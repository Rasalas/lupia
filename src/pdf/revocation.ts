import { BasicOCSPResponse, CertID, Certificate, CertificateRevocationList, CRLDistributionPoints,
  ExtKeyUsage, InfoAccess, OCSPRequest, OCSPResponse } from 'pkijs'
import { BitString } from 'asn1js'

export type Evidence = BasicOCSPResponse | CertificateRevocationList
export type Point = { kind: 'OCSP' | 'CRL'; url: string }
export type Finding = {
  status: 'good' | 'revoked'
  source: 'embedded' | 'online' | 'cache'
  kind: Point['kind']
  time: number
  until: number
}
export type Member = {
  name: string
  finding?: Finding
  points: Point[]
  lookup: (point: Point) => Promise<Finding | undefined>
}

export function usage(cert: Certificate, mask: number) {
  const ext = cert.extensions?.find(e => e.extnID === '2.5.29.15')
  return !ext || (ext.parsedValue instanceof BitString && !!(ext.parsedValue.valueBlock.valueHexView[0] & mask))
}

export function purpose(cert: Certificate, oid: string, required = false) {
  const ext = cert.extensions?.find(e => e.extnID === '2.5.29.37')
  if (!ext) return !required
  return ext.parsedValue instanceof ExtKeyUsage && ext.parsedValue.keyPurposes.includes(oid)
}

function endpoints(cert: Certificate) {
  const points = new Map<string,Point>()
  function add(kind: Point['kind'], location: { type: number; value: unknown }) {
    if (location.type !== 6 || typeof location.value !== 'string' || location.value.length > 2048) return
    try {
      const url = new URL(location.value)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port || url.hash ||
          !url.hostname.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) return
      points.set(kind + url.href, { kind, url: url.href })
    } catch { /* ignore unsupported distribution points */ }
  }
  for (const ext of cert.extensions ?? []) {
    if (ext.extnID === '1.3.6.1.5.5.7.1.1' && ext.parsedValue instanceof InfoAccess) {
      for (const item of ext.parsedValue.accessDescriptions)
        if (item.accessMethod === '1.3.6.1.5.5.7.48.1') add('OCSP', item.accessLocation)
    }
    if (ext.extnID === '2.5.29.31' && ext.parsedValue instanceof CRLDistributionPoints) {
      for (const item of ext.parsedValue.distributionPoints)
        if (Array.isArray(item.distributionPoint) && !item.reasons && !item.cRLIssuer)
          for (const location of item.distributionPoint) add('CRL', location)
    }
  }
  return [...points.values()].slice(0, 6)
}

export function unwrapOCSP(response: OCSPResponse) {
  const bytes = response.responseBytes
  if (response.responseStatus.valueBlock.valueDec !== 0 || bytes?.responseType !== '1.3.6.1.5.5.7.48.1.1') throw Error()
  return BasicOCSPResponse.fromBER(bytes.response.valueBlock.valueHexView.slice())
}

const day = 86400_000
const skew = 5 * 60_000
function current(time: number, until: number, now: number) {
  return time <= now + skew && time < until && now < until
}

// A matching serial alone is insufficient. Verify the signed bytes, authority,
// scope and validity interval before reporting either good or revoked.
export async function validateEvidence(evidence: Evidence, cert: Certificate, issuer: Certificate,
  now: number, source: Finding['source']): Promise<Finding | undefined> {
  try {
    if (!cert.issuer.isEqual(issuer.subject)) return
    if (evidence instanceof CertificateRevocationList) {
      const time = +evidence.thisUpdate.value
      const until = +(evidence.nextUpdate?.value ?? NaN)
      // Only direct, complete CRLs. A delta or partition cannot clear a certificate.
      if (!current(time, until, now) || !evidence.issuer.isEqual(issuer.subject) || !usage(issuer, 2) ||
          evidence.crlExtensions?.extensions.some(e => e.critical || ['2.5.29.27','2.5.29.28'].includes(e.extnID)) ||
          evidence.revokedCertificates?.some(c=>c.crlEntryExtensions?.extensions.some(e=>e.critical || e.extnID==='2.5.29.29')) ||
          !await evidence.verify({issuerCertificate:issuer})) return
      return { status: evidence.isCertificateRevoked(cert) ? 'revoked' : 'good', kind:'CRL', source, time, until }
    }
    const data = evidence.tbsResponseData
    if (+data.producedAt > now + skew || data.responseExtensions?.some(e=>e.critical) ||
        data.responses.length > 64 || (evidence.certs?.length ?? 0) > 12) return
    const matches = []
    for (const item of data.responses) {
      if (!item.certID.serialNumber.isEqual(cert.serialNumber)) continue
      const hashAlgorithm = new Map([['1.3.14.3.2.26','SHA-1'],['2.16.840.1.101.3.4.2.1','SHA-256'],
        ['2.16.840.1.101.3.4.2.2','SHA-384'],['2.16.840.1.101.3.4.2.3','SHA-512']]).get(item.certID.hashAlgorithm.algorithmId)
      if (!hashAlgorithm) continue
      const expected = new CertID()
      await expected.createForCertificate(cert,{issuerCertificate:issuer, hashAlgorithm})
      if (item.certID.isEqual(expected)) matches.push(item)
    }
    if (matches.length !== 1) return
    const item = matches[0]
    const time = +item.thisUpdate
    const until = item.nextUpdate ? +item.nextUpdate : time + day
    if (!current(time, until, now) || !(+data.producedAt >= time - skew && +data.producedAt < until) ||
        item.singleExtensions?.some(e=>e.critical)) return
    // Limit candidates to the CA itself and its directly delegated OCSP signers.
    const responders = [issuer]
    for (const delegate of evidence.certs ?? []) {
      if (delegate.issuer.isEqual(issuer.subject) && +delegate.notBefore.value <= Math.min(now,+data.producedAt) &&
          Math.max(now,+data.producedAt) <= +delegate.notAfter.value &&
          !delegate.extensions?.some(e=>e.critical && !e.parsedValue) &&
          purpose(delegate, '1.3.6.1.5.5.7.3.9', true) && usage(delegate,128) && await delegate.verify(issuer))
        responders.push(delegate)
    }
    const response = new BasicOCSPResponse({ tbsResponseData:data, signature:evidence.signature,
      signatureAlgorithm:evidence.signatureAlgorithm, certs:responders })
    if (!await response.verify({trustedResponders:responders})) return
    const tag = item.certStatus.idBlock
    if (tag.tagClass !== 3 || !((tag.tagNumber === 0 && !tag.isConstructed) || (tag.tagNumber === 1 && tag.isConstructed))) return
    return { status: tag.tagNumber === 1 ? 'revoked' : 'good', kind:'OCSP', source, time, until }
  } catch { return }
}

// Keep only verified results for this window. A failed refresh never clears a revocation.
const cache = new Map<string, Finding>()
function strongest(a?: Finding, b?: Finding) {
  if (!a || !b) return a ?? b
  if (a.status !== b.status) return a.status === 'revoked' ? a : b
  return a.time > b.time ? a : b
}

export async function member(cert: Certificate, issuer: Certificate, name: string, key: string,
  evidence: Evidence[], online: boolean): Promise<Member> {
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.until <= now) cache.delete(key)
  let finding: Finding | undefined = cached && current(cached.time,cached.until,now) ? {...cached,source:'cache'} : undefined
  for (const proof of evidence) finding = strongest(finding, await validateEvidence(proof, cert, issuer, now, 'embedded'))
  const points = online ? endpoints(cert) : []
  return { name, finding, points, async lookup(point) {
    if (!points.includes(point)) return
    let ocsp: string | null = null
    if (point.kind === 'OCSP') {
      const request = new OCSPRequest()
      // SHA-1 is only the issuer identifier here, never a signature we generate.
      await request.createForCertificate(cert,{issuerCertificate:issuer, hashAlgorithm:'SHA-1'})
      ocsp = btoa(String.fromCharCode(...new Uint8Array(request.toSchema(true).toBER(false))))
    }
    const { invoke } = await import('@tauri-apps/api/core')
    const result = await invoke<string>('revocation_evidence', { url:point.url, ocsp })
    const bytes = Uint8Array.from(atob(result), c=>c.charCodeAt(0))
    const proof = point.kind === 'OCSP' ? unwrapOCSP(OCSPResponse.fromBER(bytes)) : CertificateRevocationList.fromBER(bytes)
    const next = await validateEvidence(proof,cert,issuer,Date.now(),'online')
    if (next) {
      const previous = cache.get(key)
      if (!previous && cache.size >= 128) cache.delete(cache.keys().next().value!)
      cache.set(key, previous && previous.until>Date.now() ? strongest(previous,next)! : next)
    }
    return next
  }}
}
