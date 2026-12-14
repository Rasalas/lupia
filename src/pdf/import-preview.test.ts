import { describe, expect, it, vi } from 'vitest'
import { importFile } from './import'
import { openPdf } from './pdfjs'

vi.mock('./pdfjs', () => ({ openPdf: vi.fn() }))
vi.mock('./export', () => { throw new Error('The preview must not load the exporter') })
vi.mock('./decrypt', () => ({
  decryptPdf: vi.fn(async () => new Uint8Array([9])),
  PasswordError: Error, UnsupportedEncryptionError: Error,
}))

const file = new File([new Uint8Array([1, 2])], 'test.pdf')
const doc = {
  numPages: 37,
  getPage: async (i: number) => ({ getViewport: () => ({ width: i, height: 20 }) }),
} as unknown as Awaited<ReturnType<typeof openPdf>>

describe('read-only PDF preview', () => {
  it('uses the original bytes and preserves page order across batches', async () => {
    vi.mocked(openPdf).mockResolvedValueOnce(doc)
    const [source] = await importFile(file, { previewOnly: true })
    expect(source).toMatchObject({ previewOnly: true, copyOnly: true, bytes: new Uint8Array([1, 2]) })
    expect(source.pages.map(p => p.width)).toEqual(Array.from({ length: 37 }, (_, i) => i + 1))
  })

  it('retries protected documents with the unlocked bytes', async () => {
    vi.mocked(openPdf).mockRejectedValueOnce(Object.assign(new Error(), { name: 'PasswordException' }))
      .mockResolvedValueOnce(doc)
    const [source] = await importFile(file, { previewOnly: true })
    expect(source).toMatchObject({ encrypted: true, bytes: new Uint8Array([9]) })
  })
})
