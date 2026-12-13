import { tr } from '../locale'
import { useMagnify } from '../useMagnify'
import { useMemo, useRef, useState } from 'react'
import { Graph, layout } from '@dagrejs/dagre'
import { KeyRound, Link2, Minus, Plus } from 'lucide-react'
import type { SqlTable } from '../model/schema'

const row = 26
const head = 38
const width = 284
const gap = 38
const height = (t: SqlTable) => head + t.columns.length * row
type Point = { x: number; y: number }
type Edge = { from: number; to: number; column: number; other: number; title: string }

function diagram(tables: SqlTable[]) {
  const graph = new Graph({ multigraph: true }).setGraph({ rankdir: 'LR', ranksep: 134, nodesep: gap, edgesep: 16, marginx: 40, marginy: 40 })
  const ids = new Map(tables.map((t, i) => [t.name.toLowerCase(), i]))
  const edges: Edge[] = []
  tables.forEach((table, from) => table.columns.forEach(({ name, reference: ref }, column) => {
    if (!ref) return
    const to = ids.get(ref.table.toLowerCase())
    if (to === undefined) return
    const other = tables[to].columns.findIndex(c => ref.column ? c.name.toLowerCase() === ref.column.toLowerCase() : c.primary)
    edges.push({ from, to, column, other, title: table.name + '.' + name + ' → ' + ref.table + (ref.column ? '.' + ref.column : '') })
    for (const i of [from, to]) graph.setNode(String(i), { width, height: height(tables[i]) })
    graph.setEdge(String(from), String(to), {}, String(edges.length - 1))
  }))
  if (edges.length) layout(graph)
  let w = graph.graph().width || 0
  let h = graph.graph().height || 0
  const lines = edges.map(({ from, to, column, other, title }, i) => {
    const a = graph.node(String(from))
    const b = graph.node(String(to))
    const y = a.y - a.height / 2 + head + (column + .5) * row
    const v = b.y - b.height / 2 + (other < 0 ? head / 2 : head + (other + .5) * row)
    const sign = b.x >= a.x ? 1 : -1
    const x = a.x + sign * width / 2
    const u = from === to ? x : b.x - sign * width / 2
    const middle: Point[] = graph.edge(String(from), String(to), String(i)).points.slice(1,-1)
    let d = 'M' + x + ' ' + y
    if (from === to) d += ` C${x+48} ${y} ${u+48} ${v} ${u} ${v}`
    else if (middle.length <= 1) d += ` C${x+(u-x)*.55} ${y} ${u-(u-x)*.55} ${v} ${u} ${v}`
    else {
      const via = [{ x: x + sign * 36, y }, ...middle, { x: u - sign * 36, y: v }]
      for (let j = 1; j < via.length; j++) {
        const p = via[j-1], q = via[j]
        d += ` Q${p.x} ${p.y} ${(p.x+q.x)/2} ${(p.y+q.y)/2}`
      }
      d += ` Q${u-sign*36} ${v} ${u} ${v}`
    }
    return { d, x, y, title, from, to }
  })
  // Pack independent tables into balanced columns beneath the connected graph.
  const columns = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(tables.length))))
  const heights = Array<number>(columns).fill(h + gap)
  const nodes = tables.map((table, i) => {
    const n = graph.node(String(i))
    if (n) return { left: n.x - width/2, top: n.y - n.height/2, height: n.height, width }
    const col = heights.indexOf(Math.min(...heights))
    const top = heights[col]
    const left = gap + col*(width+gap)
    heights[col] += height(table) + gap
    h = Math.max(h, heights[col])
    w = Math.max(w, left + width + gap)
    return { left, top, height: height(table), width }
  })
  return { w, h, lines, nodes }
}

export default function SchemaPreview({ tables, select }: { tables: SqlTable[]; select: (name: string) => void }) {
  const { w, h, lines, nodes } = useMemo(() => diagram(tables), [tables])
  const [zoom, setZoom] = useState(1)
  const scroller = useRef<HTMLDivElement>(null)
  useMagnify(scroller,(k,x,y) => {
    const el = scroller.current!
    const box = el.getBoundingClientRect()
    const next = Math.min(2,Math.max(.25,zoom*k))
    const dx = (el.scrollLeft+x-box.left)*(next/zoom-1)
    const dy = (el.scrollTop+y-box.top)*(next/zoom-1)
    setZoom(next)
    requestAnimationFrame(()=>el.scrollBy(dx,dy))
  })
  const [active, setActive] = useState(-1)
  return <>
    <div className="schema-tools">
      <span>{tables.length} {tr("Tabellen ·")} {lines.length ? lines.length + tr(" Beziehungen") : tr("Keine Fremdschlüssel definiert")}</span>
      <button className="tool" aria-label={tr("Verkleinern")} disabled={zoom <= .25} onClick={() => setZoom(Math.max(.25,zoom-.125))}><Minus size={15}/></button>
      <button onClick={() => setZoom(1)}>{Math.round(zoom*100)} %</button>
      <button className="tool" aria-label={tr("Vergrößern")} disabled={zoom >= 2} onClick={() => setZoom(Math.min(2,zoom+.125))}><Plus size={15}/></button>
    </div>
    <div ref={scroller} className="schema-scroll" tabIndex={0} aria-label={tr("Tabellen und Beziehungen")}>
      <div style={{ width: w*zoom, height: h*zoom, overflow: 'hidden', marginInline: 'auto' }}>
        <div className="schema-board" style={{ width: w, height: h, transform: 'scale('+zoom+')', transformOrigin:'0 0' }}>
          <svg width={w} height={h} aria-label={tr("Fremdschlüssel")}>
            <defs><marker id="fk-arrow" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto">
              <path d="M0 0 L7 3.5 L0 7Z" fill="var(--accent)" /></marker></defs>
            {lines.map(({ d, x, y, title, from, to }, i) => <g key={i} opacity={active < 0 ? .7 : active === from || active === to ? 1 : .1}>
              <title>{title}</title><circle cx={x} cy={y} r={3} fill="var(--accent)" />
              <path d={d} stroke="var(--accent)" strokeWidth={active === from || active === to ? 2.4 : 1.6} fill="none" markerEnd="url(#fk-arrow)" />
            </g>)}
          </svg>
          {tables.map((table, i) => <button className="schema-node" key={table.name} onClick={() => select(table.name)}
            onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(-1)} style={nodes[i]}>
            <strong><span>{table.name}</span><small>{table.rows.length ? table.rows.length + (table.rows.length === 50 ? '+' : '') + tr(" Zeilen") : ''}</small></strong>
            {table.columns.map((column, j) => <span key={j} title={column.reference ? tr("Verweist auf ") + [column.reference.table,column.reference.column].filter(Boolean).join('.') : column.name}>
              {column.primary ? <KeyRound size={13} /> : column.reference ? <Link2 size={13} /> : <i />}
              <span>{column.name}</span><small>{column.type}</small>
            </span>)}
          </button>)}
        </div>
      </div>
    </div>
  </>
}
