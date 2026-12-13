import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { BasicOCSPResponse, Certificate, CertificateRevocationList, OCSPResponse, type SignedData } from 'pkijs'
import { Sequence, Constructed } from 'asn1js'
import { unwrapOCSP, type Evidence } from './revocation'

// Evidence is optional and may be added after signing. Always verify its own
// signature separately. Never let a malformed proof invalidate the CMS check.
export function embeddedData(doc: PDFDocument, cms: SignedData) {
  const certs = (cms.certificates ?? []).filter(c=>c instanceof Certificate)
  const proofs: Evidence[] = [...cms.ocsps ?? []]
  for (const item of cms.crls ?? []) {
    try {
      if (item instanceof CertificateRevocationList) proofs.push(item)
      else if (item.otherRevInfoFormat === '1.3.6.1.5.5.7.48.1.1') proofs.push(new BasicOCSPResponse({schema:item.otherRevInfo}))
      else if (item.otherRevInfoFormat === '1.3.6.1.5.5.7.16.2') proofs.push(unwrapOCSP(new OCSPResponse({schema:item.otherRevInfo})))
    } catch { /* not a usable proof */ }
  }
  for (const attr of cms.signerInfos[0].signedAttrs?.attributes ?? []) {
    if (attr.type !== '1.2.840.113583.1.1.8') continue // Adobe revocationInfoArchival
    for (const seq of attr.values) if (seq instanceof Sequence) {
      for (const field of seq.valueBlock.value) {
        if (!(field instanceof Constructed) || field.idBlock.tagClass !== 3) continue
        const values = field.valueBlock.value[0]
        if (values instanceof Sequence) for (const schema of values.valueBlock.value) {
          try {
            if (field.idBlock.tagNumber === 0) proofs.push(new CertificateRevocationList({schema}))
            if (field.idBlock.tagNumber === 1) proofs.push(unwrapOCSP(new OCSPResponse({schema})))
          } catch { /* ignore malformed entries */ }
        }
      }
    }
  }
  const dss = doc.catalog.lookup(PDFName.of('DSS'))
  let budget = 8 * 1024 * 1024
  if (dss instanceof PDFDict) for (const key of ['Certs','OCSPs','CRLs']) {
    const items = dss.lookup(PDFName.of(key))
    if (!(items instanceof PDFArray)) continue
    for (let i=0; i<Math.min(items.size(),32) && budget>0; i++) {
      try {
        const stream = items.lookup(i)
        if (!(stream instanceof PDFRawStream)) continue
        const limit = Math.min(budget,key==='CRLs' ? 4*1024*1024 : 128*1024)
        const bytes = new Uint8Array(decodePDFRawStream(stream).getBytes(limit+1))
        budget -= bytes.length
        if (bytes.length > limit) continue
        if (key==='Certs') certs.push(Certificate.fromBER(bytes))
        if (key==='OCSPs') proofs.push(unwrapOCSP(OCSPResponse.fromBER(bytes)))
        if (key==='CRLs') proofs.push(CertificateRevocationList.fromBER(bytes))
      } catch { /* skip only the affected entry */ }
    }
  }
  return {certs,proofs:proofs.slice(0,64)}
}
