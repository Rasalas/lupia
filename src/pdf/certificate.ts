import { tr } from '../locale'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from 'pdf-lib'
import { ContentInfo, SignedData } from 'pkijs'
import { fromBER } from 'asn1js'

// Verify detached CMS over exactly the two byte ranges surrounding /Contents.
// An earlier revision can have intact signed bytes and unsigned changes after them.
export async function inspectSignatures(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const results: string[] = []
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
      if (info.contentType !== '1.2.840.113549.1.7.2' || cms.encapContentInfo.eContent || cms.signerInfos.length !== 1) throw new Error()
      const data = new Uint8Array(length + rest)
      data.set(bytes.subarray(0, length))
      data.set(bytes.subarray(offset, offset + rest), length)
      const result = await cms.verify({ signer: 0, data: data.buffer, checkChain: false, extendedMode: true })
      const subject = result.signerCertificate?.subject.typesAndValues.find((item) => item.type === '2.5.4.3')
      const who = subject?.value.valueBlock.value || tr("Zertifikat ohne Namen")
      results.push(result.signatureVerified
        ? who + (offset + rest === bytes.length ? tr(" · Signierte Daten unverändert") : tr(" · Frühere Fassung signiert, spätere Änderungen vorhanden"))
        : tr("Signatur stimmt nicht mit den Daten überein."))
    } catch { results.push(tr("Signatur ungültig oder Format nicht unterstützt.")) }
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
