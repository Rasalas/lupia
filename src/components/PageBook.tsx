import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, TextCursorInput, Image } from 'lucide-react'
import { tr } from '../locale'
import { comicPage, listArchive } from '../model/archive'
import { lastPosition, rememberPosition } from '../model/reading'
import { useNoteKey } from './useNoteKey'
import TextReader from './TextReader'
import BinaryPreview from './BinaryPreview'
import { useMagnify } from '../useMagnify'

type Frame = { index: number; w: number; h: number; pixels: Uint8ClampedArray<ArrayBuffer>; text?: string }

export default function PageBook({ file, remember }: { file: File; remember: boolean }) {
  const djvu = /\.djvu?$/i.test(file.name)
  const [names, setNames] = useState<string[]>([])
  const [count, setCount] = useState(0)
  const [index, setIndex] = useState(0)
  const [failure, setFailure] = useState(false)
  const [frame, setFrame] = useState<Frame>()
  const [pic, setPic] = useState<{ index: number; url: string }>()
  const [asText, setAsText] = useState(false)
  const [zoom, setZoom] = useState(1)
  const worker = useRef<Worker | null>(null)
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const id = useNoteKey(remember, 'txt', file.name + '|' + file.size + '|book')
  useMagnify(area, (k) => setZoom((z) => Math.max(1, Math.min(6, z * k))))
  useEffect(() => {
    if (!count || !id) return
    setIndex(Math.min(count - 1, lastPosition(id)?.index ?? 0))
  }, [count, id])
  useEffect(() => {
    if (file.size > 128 * 1024 * 1024) {
      setFailure(true)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const timeout = setTimeout(() => {
      worker.current?.terminate()
      setFailure(true)
    }, 20000)
    if (djvu) {
      const w = new Worker(new URL('../model/djvu.worker.ts', import.meta.url), { type: 'module' })
      worker.current = w
      w.onerror = () => setFailure(true)
      w.onmessage = ({ data }) => {
        clearTimeout(timeout)
        if (!data) setFailure(true)
        else if (data.count > 0) setCount(data.count)
        else if (data.pixels) setFrame(data)
        else setFailure(true)
      }
      w.postMessage({ file })
    } else {
      void listArchive(file, signal)
        .then((entries) => {
          clearTimeout(timeout)
          const list = entries
            .map((e) => e.name)
            .filter((name) => /\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(name) && !/(^|\/)(\.|__MACOSX)/.test(name))
            .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
          if (!list.length) throw Error()
          setNames(list)
          setCount(list.length)
        })
        .catch(() => {
          if (!signal.aborted) setFailure(true)
        })
    }
    return () => {
      clearTimeout(timeout)
      controller.abort()
      worker.current?.terminate()
    }
  }, [djvu, file])
  useEffect(() => {
    if (!count) return
    setAsText(false)
    area.current?.scrollTo(0, 0)
    if (djvu) {
      worker.current?.postMessage({ index })
      return
    }
    const controller = new AbortController()
    let url = ''
    void comicPage(file, names[index], controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(new Blob([data as BlobPart]))
        setPic({ index, url })
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailure(true)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, names, count, index, djvu])
  useEffect(() => {
    if (!djvu || !count || frame?.index === index) return
    const timer = setTimeout(() => {
      worker.current?.terminate()
      setFailure(true)
    }, 20000)
    return () => clearTimeout(timer)
  }, [count, djvu, frame, index])
  useEffect(() => {
    if (frame?.index === index && canvas.current)
      canvas.current.getContext('2d')!.putImageData(new ImageData(frame.pixels, frame.w, frame.h), 0, 0)
  }, [frame, index, asText])
  function move(to: number) {
    if (to < 0 || to >= count) return
    setIndex(to)
    if (id) rememberPosition(id, { index: to, top: 0 })
  }
  if (failure) return <BinaryPreview file={file} />
  if (!count) return <p className="preview-message">{tr('Wird geöffnet …')}</p>
  const text = frame?.index === index ? frame.text : undefined
  return (
    <section
      className="book-preview paged-book"
      onKeyDown={(event) => {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
          event.preventDefault()
          move(index + (event.key === 'PageUp' ? -1 : 1))
        }
      }}
    >
      <nav className="table-tools">
        <button
          className="tool"
          aria-label={tr('Vorherige Seite')}
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        <span>{tr('Seite {0} von {1}', index + 1, count)}</span>
        <button
          className="tool"
          aria-label={tr('Nächste Seite')}
          disabled={index + 1 === count}
          onClick={() => move(index + 1)}
        >
          <ChevronRight size={17} />
        </button>
        {text && (
          <button
            className="tool"
            title={tr('Textansicht')}
            aria-label={tr('Textansicht')}
            aria-pressed={asText}
            onClick={() => setAsText(!asText)}
          >
            {asText ? <Image size={16} /> : <TextCursorInput size={16} />}
          </button>
        )}
        {!asText && (
          <input
            aria-label={tr('Zoom')}
            type="range"
            min="1"
            max="6"
            step=".1"
            value={zoom}
            onChange={(e) => setZoom(+e.target.value)}
          />
        )}
      </nav>
      {asText && text ? (
        <TextReader
          key={index}
          text={text}
          identity={file.name + ':' + index}
          markdown={false}
          clipped={false}
          remember={remember}
        />
      ) : (
        <div className="page-art" ref={area} tabIndex={0}>
          <div style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}>
            {djvu
              ? frame?.index === index && <canvas ref={canvas} width={frame.w} height={frame.h} />
              : pic?.index === index && <img src={pic.url} alt={names[index]} onError={() => setFailure(true)} />}
          </div>
        </div>
      )}
    </section>
  )
}
