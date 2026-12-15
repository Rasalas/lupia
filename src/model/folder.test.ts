import { describe, expect, it } from 'vitest'
import { fileType, imageTypes, makeFolder, previewType, previewTypes, visibleFiles, webFolder } from './folder'
import { mediaFallback } from './mediaFallback'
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

  it('routes phone and MPEG videos to the player and a matching fallback', () => {
    for (const [ext, mime, format] of [
      ['3GP', 'video/3gpp', 'mov'], ['3gpp', 'video/3gpp', 'mov'], ['3g2', 'video/3gpp2', 'mov'],
      ['MPG', 'video/mpeg', 'mpeg'], ['mpeg', 'video/mpeg', 'mpeg'], ['mpe', 'video/mpeg', 'mpeg'],
    ]) {
      const file = 'clip.' + ext
      expect(fileType(file)).toBe(mime)
      expect(mediaFallback(file)).toEqual({format, video: true})
      expect(config.bundle.fileAssociations.find(group => group.ext.includes(ext.toLowerCase()))?.mimeType).toBe(mime)
    }
    expect(mediaFallback('clip.mpg.m3u8')).toBeUndefined()
    expect(mediaFallback('clip.constructor')).toBeUndefined()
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
