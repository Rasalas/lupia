import { describe, expect, it } from 'vitest'
import { fileType, imageTypes, makeFolder, previewType, previewTypes, visibleFiles, webFolder } from './folder'
import config from '../../src-tauri/tauri.conf.json'

describe('folder preview', () => {
  it('orders immediate siblings naturally without loading their contents', () => {
    const entries = ['a10.avif', 'a2.PNG', 'a1.pdf', '.x.jpg', 'x.exe', 'b.txt'].map((name) => ({
      name, load: async (): Promise<File> => { throw new Error('unexpected read') },
    }))
    const folder = makeFolder('Fotos', entries, 'a10.avif')!
    expect(folder.current).toBe(entries[0])
    expect(visibleFiles(folder).map((f) => f.name)).toEqual(['a2.PNG', 'a10.avif'])
    expect(visibleFiles({ ...folder, imagesOnly: false }).map((f) => f.name)).toEqual(['a1.pdf', 'a2.PNG', 'a10.avif', 'b.txt', 'x.exe'])
    expect(makeFolder('', entries, 'x.exe')?.current.name).toBe('x.exe')
  })

  it('excludes nested files from web directories', () => {
    const folder = webFolder(['test/sub/a.jpg', 'test/b.mov'].map((webkitRelativePath) =>
      ({ webkitRelativePath, name: webkitRelativePath.split('/').at(-1) }) as File))
    expect(folder?.entries.map((f) => f.name)).toEqual(['b.mov'])
    expect(folder?.imagesOnly).toBe(false)
    expect(webFolder([])).toBeUndefined()
  })

  it('keeps the native and web lists in sync', () => {
    expect(config.bundle.fileAssociations.flatMap((f) => f.ext).sort()).toEqual(['pdf', ...Object.keys(imageTypes), ...Object.keys(previewTypes)].sort())
    expect(previewType('Clip.MP4')).toBe('video/mp4')
    expect(previewType('report.Md')).toBe('text/markdown')
    expect(previewType('report.pdf')).toBe('')
    expect(fileType('constructor')).toBe('')
    expect(fileType('file.constructor')).toBe('')
  })
})
