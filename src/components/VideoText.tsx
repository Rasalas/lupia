import { useEffect, useRef, type RefObject } from 'react'
import { pageFromRecognition } from '../model/ocr'
import { renderOcrLayer } from '../ocr/layer'
import { inkMask } from '../ocr/shimmer'

/** Match the actual video content, including the letterbox bars in fullscreen. */
function followVideo(video: HTMLVideoElement, box: HTMLElement, width: number, height: number) {
  const parent = video.parentElement!
  const position = () => {
    const fit = Math.min(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight)
    const scale = (getComputedStyle(video).objectFit === 'scale-down' ? Math.min(1, fit) : fit) * video.videoWidth / width
    box.style.left = video.offsetLeft + (video.clientWidth - width * scale) / 2 + 'px'
    box.style.top = video.offsetTop + (video.clientHeight - height * scale) / 2 + 'px'
    box.style.transform = 'scale(' + scale + ')'
  }
  box.style.width = width + 'px'
  box.style.height = height + 'px'
  position()
  const observer = new ResizeObserver(position)
  observer.observe(video)
  observer.observe(parent)
  return () => observer.disconnect()
}

/** Only the main player reads a settled still. No snapshots or text are persisted. */
export function VideoText({ player }: { player: RefObject<HTMLMediaElement | null> }) {
  const overlay = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const video = player.current
    if (!(video instanceof HTMLVideoElement)) return
    const box = overlay.current!
    let pending: AbortController | undefined
    let timer: number | undefined
    let detach: (() => void) | undefined
    const clear = () => {
      clearTimeout(timer)
      pending?.abort()
      detach?.()
      detach = undefined
      box.replaceChildren()
    }
    const ready = () => video.paused && !video.seeking && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0
    const read = async (signal: AbortSignal) => {
      const { recognize, release } = await import('../ocr/engine')
      if (signal.aborted || !ready()) return
      const canvas = document.createElement('canvas')
      // Enlarge small screen recordings, cap 4K footage to keep pause inexpensive.
      const scale = Math.min(2, 2048 / Math.max(video.videoWidth, video.videoHeight))
      const width = canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
      const height = canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
      const discard = () => { canvas.width = canvas.height = 0 }
      signal.addEventListener('abort', discard, { once: true })
      try {
        canvas.getContext('2d', { willReadFrequently: true })!.drawImage(video, 0, 0, width, height)
        const blocks = await recognize(canvas, 150, undefined, signal)
        if (signal.aborted || !ready()) return
        const size = { width, height }
        const page = pageFromRecognition(blocks, 1, size, 0)
        if (!page.lines.length) return
        renderOcrLayer(box, page, size, 0, width)
        detach = followVideo(video, box, width, height)
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const mask = inkMask(canvas, page, size, 0)
          mask.addEventListener('animationend', () => mask.remove(), { once: true })
          box.append(mask)
        }
      } finally {
        signal.removeEventListener('abort', discard)
        discard()
        release()
      }
    }
    const schedule = () => {
      clear()
      if (!ready()) return
      timer = window.setTimeout(() => {
        pending = new AbortController()
        // Some decoders permit playback but disallow reading pixels.
        void read(pending.signal).catch(() => {})
      }, 500)
    }
    const events = ['loadeddata', 'pause', 'seeked', 'resize', 'ended']
    const reset = ['play', 'seeking', 'emptied']
    events.forEach(event => video.addEventListener(event, schedule))
    reset.forEach(event => video.addEventListener(event, clear))
    schedule()
    return () => {
      events.forEach(event => video.removeEventListener(event, schedule))
      reset.forEach(event => video.removeEventListener(event, clear))
      clear()
    }
  }, [player])
  return <div className="video-text" ref={overlay} />
}
