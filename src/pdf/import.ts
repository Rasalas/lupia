import { tr } from '../locale'
import { fileType } from '../model/folder'
import { newId } from '../model/ids'
import type { PageSize, Source } from '../model/types'
import { PasswordError, UnsupportedEncryptionError, decryptPdf } from './decrypt'
import { ImportError } from './errors'
import { importImage } from './image-import'
import { openPdf } from './pdfjs'

export { ImportError }

export interface ImportOptions {
  /** Resolves with the password, or null when the user skips the file. */
  askPassword?: (request: { name: string; wrong: boolean }) => Promise<string | null>
  /** Passes on something the user should know about a file. */
  notify?: (text: string) => void
}

export const ACCEPT = 'application/pdf,.pdf,image/*,.avif,.webp,.heic,.heif,.tif,.tiff,.svg,.jfif,.jpe'

/** Most files make one source, a TIFF one per page, and a skipped password-protected PDF none. */
export async function importFile(file: File, options: ImportOptions = {}): Promise<Source[]> {
  if (/\.(pptx|odp)$/i.test(file.name)) {
    try {
      const pdf = await (await import('./slides')).slidesPdf(file)
      const doc = await importPdf(pdf,options)
      return doc ? [{...doc, slideFormat:/\.odp$/i.test(file.name)?'odp':'pptx'}] : []
    } catch (e) {
      if (e instanceof ImportError) throw e
      throw new ImportError(tr("Die Präsentation konnte nicht gelesen werden."))
    }
  }
  const byName = fileType(file.name)
  if (file.type === 'application/pdf' || byName === 'application/pdf') {
    const source = await importPdf(file, options)
    return source ? [source] : []
  }
  const type = file.type.startsWith('image/') ? file.type : byName
  if (type.startsWith('image/')) return importImage(file, type)
  if (file.size === 0 && !file.type) throw new ImportError(tr("„{0}“ ist ein Ordner oder leer. Bitte die Dateien darin auswählen.", file.name))
  throw new ImportError(tr("„{0}“ ist weder ein PDF noch ein Bild.", file.name))
}

const unreadable = (file: File) => new ImportError(tr("„{0}“ konnte nicht gelesen werden. Die Datei ist vielleicht beschädigt.", file.name))

async function importPdf(file: File, options: ImportOptions): Promise<Source | null> {
  const id = newId()
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer())
  // pdf-lib must be able to read the file, or it could not be exported later.
  const { loadForExport, isEncryptedError } = await import('./export')
  let parsed
  let encrypted = false
  try {
    parsed = await loadForExport(bytes)
  } catch (e) {
    if (!isEncryptedError(e)) throw unreadable(file)
    // From here on the source holds the decrypted bytes, so everything else works as for any PDF.
    const plain = await unlock(file, bytes, options)
    if (!plain) return null
    encrypted = true
    bytes = plain
    try {
      parsed = await loadForExport(bytes)
    } catch {
      throw unreadable(file)
    }
  }
  const { PDFDict, PDFName } = await import('pdf-lib')
  // The page-based exporter cannot preserve document-level attachments or
  // editable form definitions. Do not silently drop them on a direct save.
  const names = parsed.catalog.lookup(PDFName.of('Names'))
  const copyOnly = parsed.catalog.has(PDFName.of('AcroForm')) || parsed.catalog.has(PDFName.of('AF')) ||
    (names instanceof PDFDict && names.has(PDFName.of('EmbeddedFiles')))
  const signed = parsed.context.enumerateIndirectObjects().some(([, obj]) => obj instanceof PDFDict && obj.has(PDFName.of('ByteRange')))
  const { readInvoice } = await import('./invoice')
  let invoice
  try {
    invoice = readInvoice(parsed)
  } catch {
    // Malformed PDF attachment dictionaries must not block opening the pages.
  }
  let highlights
  if (!signed && !invoice && parsed.getPages().some((page) => page.node.Annots()?.size())) {
    try {
      const { takeHighlights } = await import('./highlights')
      const original = bytes
      const working = await (await import('pdf-lib')).PDFDocument.load(original, { updateMetadata: false })
      const extracted = takeHighlights(working)
      if (extracted) {
        bytes = await working.save()
        highlights = extracted
      }
    } catch { /* Leave unfamiliar annotations untouched. */ }
  }
  let doc
  try {
    doc = await openPdf({ id, bytes })
  } catch {
    throw unreadable(file)
  }
  const pages: PageSize[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const { width, height } = (await doc.getPage(i)).getViewport({ scale: 1 })
    pages.push({ width, height })
  }
  if (pages.length === 0) throw new ImportError(tr("„{0}“ enthält keine Seiten.", file.name))
  const { readBookmarks } = await import('./bookmarks')
  const bookmarks = await readBookmarks(doc).catch(() => undefined)
  const { detectJbig2 } = await import('./jbig2')
  const jbig2 = detectJbig2(parsed.getPages()) ?? undefined
  return { id, name: file.name, kind: 'pdf', mime: 'application/pdf', bytes, pages, bookmarks, invoice, signed, encrypted, copyOnly, highlights, fingerprint: doc.fingerprints[0] + '-' + bytes.length, ...(jbig2 && { jbig2 }) }
}

/** Returns the unencrypted bytes, or null when the user skips the file. */
async function unlock(file: File, bytes: Uint8Array, { askPassword, notify }: ImportOptions): Promise<Uint8Array | null> {
  // The empty password first: files that only restrict permissions open without asking.
  let password = ''
  for (;;) {
    try {
      const plain = await decryptPdf(bytes, password)
      notify?.(
        password
          ? tr("„{0}“ ist entsperrt. Für eine geschützte Kopie unter „Sichern“ ein neues Passwort festlegen.", file.name)
          : tr("„{0}“ hat Nutzungsbeschränkungen, etwa gegen Drucken. Gesicherte Kopien enthalten sie nicht mehr.", file.name),
      )
      return plain
    } catch (e) {
      if (e instanceof UnsupportedEncryptionError) {
        throw new ImportError(tr("„{0}“ ist mit einem Verfahren geschützt, das hier nicht geöffnet werden kann (etwa Zertifikat oder Rechteverwaltung).", file.name))
      }
      if (!(e instanceof PasswordError)) throw unreadable(file)
    }
    if (!askPassword) throw new ImportError(tr("„{0}“ ist passwortgeschützt.", file.name))
    const next = await askPassword({ name: file.name, wrong: password !== '' })
    if (next === null) return null
    password = next
  }
}

export function blankSource(size: PageSize): Source {
  return { id: newId(), name: tr("Leere Seite"), kind: 'blank', mime: null, bytes: null, pages: [size] }
}

export { A4 } from '../model/pages'
