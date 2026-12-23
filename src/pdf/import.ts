import { tr } from '../locale'
import { designTypes, extraImages, fileType, isDesign, rawTypes } from '../model/folder'
import { newId } from '../model/ids'
import type { PageSize, Source } from '../model/types'
import { PasswordError, UnsupportedEncryptionError, decryptPdf } from './decrypt'
import { recentPasswords, rememberPassword } from '../model/passwords'
import { ImportError } from './errors'
import { importImage } from './image-import'
import { openPdf } from './pdfjs'

export { ImportError }

export type PasswordAnswer = { password: string; remember: boolean } | null

export interface ImportOptions {
  /** Standalone read-only viewer. Never used when editing or exporting. */
  previewOnly?: boolean
  /** Owned by the current window. Never included in a source or snapshot. */
  passwords?: Map<string,string>
  /** Resolves with the password, or null when the user skips the file. */
  askPassword?: (request: { name: string; wrong: boolean; canRemember: boolean }) => Promise<PasswordAnswer>
  /** Passes on something the user should know about a file. */
  notify?: (text: string) => void
}

export const ACCEPT = 'application/pdf,.pdf,image/*,.avif,.webp,.heic,.heif,.tif,.tiff,.svg,.jfif,.jpe,' + Object.keys({...rawTypes, ...designTypes, ...extraImages}).map(ext=>'.'+ext).join(',')

/** Most files make one source, a TIFF one per page, and a skipped password-protected PDF none. */
export async function importFile(file: File, options: ImportOptions = {}): Promise<Source[]> {
  if (/\.(pptx|odp|ppt|key)$/i.test(file.name)) {
    try {
      const pdf = await (await import('./slides')).slidesPdf(file)
      const doc = await importPdf(pdf,options)
      return doc ? [{...doc, slideFormat:file.name.split('.').at(-1)!.toLowerCase() as Source['slideFormat']}] : []
    } catch (e) {
      if (e instanceof ImportError) throw e
      throw new ImportError(tr("Die Präsentation konnte nicht gelesen werden."))
    }
  }
  const byName = fileType(file.name)
  if (Object.hasOwn(extraImages,file.name.split('.').at(-1)!.toLowerCase())) return importImage(file, byName)
  if (isDesign(file.name)) {
    if (file.size > 160*1024*1024) throw new ImportError(tr("Die Datei ist für die Vorschau zu groß."))
    if (/\.ait?$/i.test(file.name) && await file.slice(0,5).text() === '%PDF-') {
      const doc = await importPdf(file, options)
      return doc ? [{ ...doc, copyOnly:true, designPreview:'pdf' }] : []
    }
    return importImage(file, byName)
  }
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

async function pageSizes(doc: Awaited<ReturnType<typeof openPdf>>, file: File) {
  const pages: PageSize[] = []
  // Keep the PDF worker busy without queuing an entire book at once.
  for (let start = 1; start <= doc.numPages; start += 16) {
    const count = Math.min(16, doc.numPages - start + 1)
    const batch = await Promise.all(Array.from({ length: count }, (_, i) => doc.getPage(start + i)))
    for (const page of batch) {
      const { width, height } = page.getViewport({ scale: 1 })
      pages.push({ width, height })
    }
  }
  if (!pages.length) throw new ImportError(tr("„{0}“ enthält keine Seiten.", file.name))
  return pages
}

async function importPdf(file: File, options: ImportOptions): Promise<Source | null> {
  const id = newId()
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer())
  if (options.previewOnly) {
    // Let PDF.js draw the original widgets and annotations. The viewer has no
    // need for an editable copy, signature analysis or attachment extraction.
    let doc
    let encrypted = false
    try {
      doc = await openPdf({ id, bytes })
    } catch (error) {
      if (!(error instanceof Error && error.name === 'PasswordException')) throw unreadable(file)
      const plain = await unlock(file, bytes, options)
      if (!plain) return null
      bytes = plain
      encrypted = true
      doc = await openPdf({ id, bytes }).catch(() => { throw unreadable(file) })
    }
    return { id, name: file.name, kind: 'pdf', mime: 'application/pdf', bytes, encrypted,
      pages: await pageSizes(doc, file), copyOnly: true, previewOnly: true }
  }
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
  const pages = await pageSizes(doc, file)
  const { readBookmarks } = await import('./bookmarks')
  const bookmarks = await readBookmarks(doc).catch(() => undefined)
  const { detectJbig2 } = await import('./jbig2')
  const jbig2 = detectJbig2(parsed.getPages()) ?? undefined
  return { id, name: file.name, kind: 'pdf', mime: 'application/pdf', bytes, pages, bookmarks, invoice, signed, encrypted, copyOnly, highlights, fingerprint: doc.fingerprints[0] + '-' + bytes.length, ...(jbig2 && { jbig2 }) }
}

/** Returns the unencrypted bytes, or null when the user skips the file. */
async function unlock(file: File, bytes: Uint8Array, { askPassword, passwords, notify }: ImportOptions): Promise<Uint8Array | null> {
  // Bind the password to the original encrypted bytes, never the filename or
  // a mutable PDF ID. Without Web Crypto keep the normal prompt available.
  const key = passwords && globalThis.crypto?.subtle
    ? await crypto.subtle.digest('SHA-256', bytes as BufferSource)
        .then(hash => Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join(''))
        .catch(() => undefined)
    : undefined
  // Restriction-only PDFs open with an empty password. After that, silently
  // try the passwords remembered for other files.
  const known = key && passwords?.get(key)
  const candidates = [...new Set([...(known ? [known] : []), '', ...recentPasswords(passwords)])]
  let password = candidates.shift()!
  let remember = !!password
  let asked = false
  for (;;) {
    try {
      const plain = await decryptPdf(bytes, password)
      if (key && remember && password) rememberPassword(passwords, key, password)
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
    if (candidates.length) {
      password = candidates.shift()!
      remember = true
      continue
    }
    if (!askPassword) throw new ImportError(tr("„{0}“ ist passwortgeschützt.", file.name))
    if (key) passwords?.delete(key)
    const next = await askPassword({ name: file.name, wrong: asked, canRemember: !!key })
    if (next === null) return null
    asked = true
    password = next.password
    remember = next.remember
  }
}

export function blankSource(size: PageSize): Source {
  return { id: newId(), name: tr("Leere Seite"), kind: 'blank', mime: null, bytes: null, pages: [size] }
}

export { A4 } from '../model/pages'
