import { PDFHexString, PDFName, type PDFDocument } from 'pdf-lib'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Page } from '../model/types'

/** Only internal destinations are bookmarks. Never follow URLs or execute PDF actions. */
export async function readBookmarks(doc: Pick<PDFDocumentProxy, 'getOutline' | 'getDestination' | 'getPageIndex' | 'numPages'>) {
  const result: Record<number, string[]> = {}
  const tree = await doc.getOutline()
  const stack = [...(tree ?? [])].reverse()
  while (stack.length) {
    const node = stack.pop()!
    if (node.items?.length) stack.push(...[...node.items].reverse())
    const title = node.title?.trim()
    if (!title || !node.dest) continue
    try {
      const dest = typeof node.dest === 'string' ? await doc.getDestination(node.dest) : node.dest
      if (!dest?.length) continue
      const index = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0])
      if (Number.isInteger(index) && index >= 0 && index < doc.numPages) (result[index] ??= []).push(title)
    } catch {
      // A broken destination must not prevent the rest of the outline from opening.
    }
  }
  return result
}

/** Page references come from the finished document so sorting and extraction preserve destinations. */
export function writeBookmarks(doc: PDFDocument, pages: Page[]) {
  const items = pages.flatMap((page, index) => (page.bookmarks ?? []).map((title) => ({ index, title })))
  if (!items.length) return
  const ctx = doc.context
  const root = ctx.nextRef()
  const refs = items.map(() => ctx.nextRef())
  ctx.assign(root, ctx.obj({ Type: 'Outlines', Count: items.length, First: refs[0], Last: refs.at(-1) }))
  doc.catalog.set(PDFName.of('Outlines'), root)
  const targets = doc.getPages()
  items.forEach(({ index, title }, i) => {
    ctx.assign(refs[i], ctx.obj({
      Title: PDFHexString.fromText(title),
      Parent: root,
      Prev: refs[i - 1],
      Next: refs[i + 1],
      Dest: [targets[index].ref, 'Fit'],
    }))
  })
}
