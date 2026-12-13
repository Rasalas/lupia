import type { Inspection } from '../model/certificates'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from 'pdf-lib'
import { ContentInfo, SignedData } from 'pkijs'
import { assess, identity, type Root } from './trust'
import { embeddedData } from './evidence'
import { fromBER } from 'asn1js'

// Verify detached CMS over exactly the two byte ranges surrounding /Contents.
// An earlier revision can have intact signed bytes and unsigned changes after them.
export async function inspectSignatures(bytes: Uint8Array, root?: Root) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const results: Inspection[] = []
  const name = PDFName.of
  for (const [, dict] of doc.context.enumerateIndirectObjects()) {
    if (!(dict instanceof PDFDict) || !dict.has(name('ByteRange'))) continue
    try {
      const ranges = dict.lookup(name('ByteRange'), PDFArray)
      const contents = dict.lookup(name('Contents'), PDFHexString)
      const [start, length, offset, rest] = ranges.asArray().map((n) => n instanceof PDFNumber ? n.asNumber() : NaN)
      if (ranges.size() !== 4 || start !== 0 || ![length, offset, rest].every(Number.isSafeInteger) ||
          length <= 0 || offset <= length || rest <= 0 || offset + rest > bytes.length) throw new Error()
      const gap = new TextDecoder().decode(bytes.subarray(length, offset))
      if (!/^<[0-9a-f\s]+>$/i.test(gap) || gap.slice(1, -1).replace(/\s/g, '').toLowerCase() !== contents.asString().toLowerCase()) throw new Error()
      const info = new ContentInfo({ schema: fromBER(contents.asBytes()).result })
      const cms = new SignedData({ schema: info.content })
      // Document timestamps have encapsulated TSTInfo, not a detached PDF
      // signature. The EU checker validates these as archival evidence.
      if (dict.lookup(name('SubFilter')) === name('ETSI.RFC3161') &&
          cms.encapContentInfo.eContentType === '1.2.840.113549.1.9.16.1.4') continue
      if (info.contentType !== '1.2.840.113549.1.7.2' || cms.encapContentInfo.eContent || cms.signerInfos.length !== 1) throw new Error()
      const data = new Uint8Array(length + rest)
      data.set(bytes.subarray(0, length))
      data.set(bytes.subarray(offset, offset + rest), length)
      const result = await cms.verify({ signer: 0, data: data.buffer, checkChain: false, extendedMode: true })
      const signer = result.signerCertificate
      if (result.signatureVerified !== true || !signer) {
        results.push({status:'invalid'})
        continue
      }
      const {certs,proofs} = embeddedData(doc,cms)
      results.push({status:offset + rest === bytes.length ? 'intact' : 'earlier',
        certificate:await identity(signer), trust:await assess(signer,certs,proofs,root)})
    } catch { results.push({status:'unsupported'}) }
  }
  return results
}

export async function signPdf(bytes: Uint8Array, key: Uint8Array, password: string) {
  const { PDF, P12Signer } = await import('@libpdf/core')
  const signer = await P12Signer.create(key, password, { buildChain: false })
  const pdf = await PDF.load(bytes.slice())
  const signed = await pdf.sign({ signer, level: 'B-B' })
  return signed.bytes
}
