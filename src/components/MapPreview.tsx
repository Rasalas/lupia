import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, Maximize } from 'lucide-react'
import { feature } from 'topojson-client'
import type { Topology, GeometryObject } from 'topojson-specification'
import type { Position } from 'geojson'
import land from 'world-atlas/land-110m.json'
import { tr, language } from '../locale'
import { geometry, readRoute } from '../model/route'
import { useMagnify } from '../useMagnify'
import BinaryPreview from './BinaryPreview'

const atlas = land as unknown as Topology
const coast = geometry(feature(atlas, atlas.objects.land as GeometryObject)).paths
type Route = ReturnType<typeof readRoute>
function MapView({ route }: { route: Route }) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState([0, 0])
  const [cursor, setCursor] = useState<number>()
  const scale = (factor: number) => setZoom((z) => Math.max(0.125, Math.min(50, z * factor)))
  useMagnify(host, scale)
  const { paths, km, heights } = route
  const selected = cursor === undefined ? undefined : heights[cursor]
  const { min, max, profile } = useMemo(() => {
    let min = Infinity,
      max = -Infinity
    for (const { z } of heights) {
      min = Math.min(z, min)
      max = Math.max(z, max)
    }
    const profile = km
      ? heights
          .map(
            ({ km: d, z }) =>
              ((d / km) * 1000).toFixed(2) + ',' + (94 - (88 * (z - min)) / Math.max(1, max - min)).toFixed(2),
          )
          .join(' ')
      : ''
    return { min, max, profile }
  }, [heights, km])
  useEffect(() => {
    const el = canvas.current!
    function draw() {
      const w = el.clientWidth,
        h = el.clientHeight,
        r = Math.min(devicePixelRatio, 2)
      el.width = w * r
      el.height = h * r
      const ctx = el.getContext('2d')!
      ctx.scale(r, r)
      const css = getComputedStyle(el)
      const color = (key: string) => css.getPropertyValue(key)
      let x1 = 180,
        x2 = -180,
        y1 = 90,
        y2 = -90
      for (const path of paths)
        for (const [x, y] of path.points) {
          x1 = Math.min(x, x1)
          x2 = Math.max(x, x2)
          y1 = Math.min(y, y1)
          y2 = Math.max(y, y2)
        }
      const lat = (y1 + y2) / 2,
        lon = (x1 + x2) / 2,
        ratio = Math.max(0.02, Math.cos((lat * Math.PI) / 180))
      const s = zoom * Math.min(w / Math.max(0.02, (x2 - x1) * ratio), h / Math.max(0.02, y2 - y1)) * 0.81
      if (!s) return
      const x = (p: number) => (p - lon) * s * ratio + w / 2 + offset[0],
        y = (p: number) => (lat - p) * s + h / 2 + offset[1]
      function line(points: Position[], closed: boolean, base = false) {
        ctx.beginPath()
        for (const [a, b] of points) ctx.lineTo(x(a), y(b))
        if (closed) {
          ctx.fillStyle = base ? color('--control-hover') : color('--accent-soft')
          ctx.fill('evenodd')
        }
        ctx.strokeStyle = color(base ? '--hairline' : '--accent-strong')
        ctx.lineWidth = base ? 1 : 3
        ctx.stroke()
      }
      for (const path of coast) line(path.points, true, true)
      ctx.fillStyle = color('--text-2')
      ctx.font = '11px system-ui'
      ctx.strokeStyle = color('--hairline')
      ctx.lineWidth = 1
      for (const axis of [0, 1]) {
        const mid = axis ? lat : lon,
          per = s * (axis ? 1 : ratio)
        const step =
          10 ** Math.floor(Math.log10(100 / per)) * (per * 10 ** Math.floor(Math.log10(100 / per)) < 40 ? 5 : 2)
        const center = mid + (offset[axis] / per) * (axis ? 1 : -1)
        for (let i = -25; i <= 25; i++) {
          const value = (Math.round(center / step) + i) * step
          if (Math.abs(value) > (axis ? 90 : 180)) continue
          const a = axis ? y(value) : x(value)
          ctx.beginPath()
          ctx.moveTo(axis ? 0 : a, axis ? a : 0)
          ctx.lineTo(axis ? w : a, axis ? a : h)
          ctx.stroke()
          ctx.fillText(+value.toFixed(5) + '°', axis ? 8 : a + 5, axis ? a - 5 : h - 8)
        }
      }
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      const dot = ([a, b]: Position, fill: string) => {
        ctx.beginPath()
        ctx.arc(x(a), y(b), 5, 0, Math.PI * 2)
        ctx.fillStyle = fill
        ctx.fill()
        ctx.strokeStyle = color('--surface')
        ctx.lineWidth = 2
        ctx.stroke()
      }
      for (const path of paths) {
        line(path.points, path.closed)
        if (!path.closed) {
          dot(path.points[0], color('--accent'))
          if (path.points.length > 1) dot(path.points.at(-1)!, '#e68642')
          if (path.name) {
            ctx.fillStyle = color('--text')
            ctx.fillText(path.name.slice(0, 60), x(path.points[0][0]) + 10, y(path.points[0][1]) - 6)
          }
        }
      }
      if (selected) dot(selected.p, '#ec4f51')
    }
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    const theme = new MutationObserver(draw)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    draw()
    return () => {
      observer.disconnect()
      theme.disconnect()
    }
  }, [paths, zoom, offset, selected])
  return (
    <section className="map-preview">
      <div ref={host}>
        <canvas
          ref={canvas}
          aria-label={tr('Karte')}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              setOffset(([x, y]) => [x + e.movementX, y + e.movementY])
          }}
        />
        <nav>
          {km > 0 && <strong>{km.toLocaleString(language(), { maximumFractionDigits: 2 })} km</strong>}
          <button className="tool" aria-label={tr('Verkleinern')} onClick={() => scale(0.75)}>
            <Minus size={16} />
          </button>
          <button className="tool" aria-label={tr('Vergrößern')} onClick={() => scale(1.33)}>
            <Plus size={16} />
          </button>
          <button
            className="tool"
            aria-label={tr('Ansicht zurücksetzen')}
            onClick={() => {
              setZoom(1)
              setOffset([0, 0])
            }}
          >
            <Maximize size={16} />
          </button>
        </nav>
      </div>
      {km > 0 && heights.length > 1 && (
        <footer>
          <span>
            {tr('Höhenprofil')} · {Math.round(min)}–{Math.round(max)} m
          </span>
          {selected && (
            <strong>
              {selected.km.toFixed(2)} km · {Math.round(selected.z)} m
            </strong>
          )}
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            onPointerLeave={() => setCursor(undefined)}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const target = ((e.clientX - rect.left) / rect.width) * km
              let lo = 0,
                hi = heights.length - 1
              while (lo < hi) {
                const m = (lo + hi) >> 1
                if (heights[m].km < target) lo = m + 1
                else hi = m
              }
              setCursor(lo)
            }}
          >
            <polyline
              fill="none"
              stroke="var(--accent-strong)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              points={profile}
            />
            {selected && (
              <line x1={(selected.km / km) * 1000} x2={(selected.km / km) * 1000} y2="100" stroke="currentColor" />
            )}
          </svg>
        </footer>
      )}
    </section>
  )
}

export default function MapPreview({ file }: { file: File }) {
  const [data, setData] = useState<Route | null>()
  useEffect(() => {
    let live = true
    if (file.size > 24 * 1024 * 1024) {
      setData(null)
      return
    }
    void file
      .text()
      .then((text) => {
        if (live) setData(readRoute(file.name, text))
      })
      .catch(() => {
        if (live) setData(null)
      })
    return () => {
      live = false
    }
  }, [file])
  if (data === null) return <BinaryPreview file={file} />
  return data ? <MapView route={data} /> : <p className="preview-message">{tr('Wird geladen …')}</p>
}
