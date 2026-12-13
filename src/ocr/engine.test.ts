import { describe, expect, it, vi } from 'vitest'
import { recognize, release, toPgm } from './engine'

const worker = vi.hoisted(() => ({ setParameters: vi.fn(), recognize: vi.fn(), terminate: vi.fn() }))
vi.mock('tesseract.js', () => ({ createWorker: async () => worker }))

it('finishes a scan, skips abandoned video frames and only then reads the paused frame', async () => {
  vi.stubGlobal('document', { baseURI: 'https://localhost/' })
  vi.useFakeTimers()
  try {
    const canvas = { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8Array(4) }) }) } as unknown as HTMLCanvasElement
    worker.recognize.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 17000))
      return { data: { blocks: [] } }
    }).mockResolvedValue({ data: { blocks: [] } })
    const scan = recognize(canvas, 300)
    await vi.advanceTimersByTimeAsync(0)
    const abort = new AbortController()
    const abandoned = recognize(canvas, 150, undefined, abort.signal)
    const frame = recognize(canvas, 150)
    abort.abort()
    release()
    await vi.advanceTimersByTimeAsync(16000)
    expect(worker.setParameters).toHaveBeenCalledTimes(1)
    expect(worker.terminate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(await Promise.all([scan, abandoned, frame])).toEqual([[], null, []])
    expect(worker.recognize).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(16000)
    expect(worker.terminate).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

describe('toPgm', () => {
  it('writes a binary grey image with the luminance of each pixel', () => {
    const rgba = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255])
    const canvas = { width: 2, height: 2, getContext: () => ({ getImageData: () => ({ data: rgba }) }) } as unknown as HTMLCanvasElement
    const pgm = toPgm(canvas)
    const header = 'P5\n2 2\n255\n'
    expect(new TextDecoder().decode(pgm.subarray(0, header.length))).toBe(header)
    expect([...pgm.subarray(header.length)]).toEqual([255, 0, 76, 127])
  })
})
