import { tr, language } from '../locale'
import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, CodeXml, Table2, ListFilter, X, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { privateColumnsOf, cellType, compareCells, hasRowIndex, headerRows, parseTable, printTables } from '../model/table'
import { usePointNotes } from './usePointNotes'
import { SecretValue } from './SecretValue'
import { hidden } from '../model/privacy'

function ColumnFilter({name,data,column,head,value,change}:{name:string;data:string[][];column:number;head:number;value?:string;change:(value?:string)=>void}) {
  const panel = useRef<HTMLDivElement>(null)
  const [query,setQuery] = useState('')
  const [open,setOpen] = useState(false)
  const options = useMemo(()=>open ? [...new Set(data.slice(head).map(row=>row[column] ?? ''))].sort(compareCells) : [],[open,data,column,head])
  const matching = options.filter(v=>v.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  function choose(v?:string) { change(v); panel.current?.hidePopover() }
  return <>
    <button aria-label={tr("{0} filtern", name)} title={tr("{0} filtern", name)} aria-pressed={value!==undefined} onClick={e=>{
      const rect = e.currentTarget.getBoundingClientRect()
      const el = panel.current!
      el.style.left = Math.max(6,Math.min(innerWidth-248,rect.right-230))+'px'
      el.style.top = Math.max(6,Math.min(innerHeight-320,rect.bottom+5))+'px'
      setQuery('')
      el.showPopover()
      el.querySelector('input')?.focus()
    }}><ListFilter size={15}/></button>
    <div popover="auto" onKeyDown={e=>e.stopPropagation()} onToggle={e=>setOpen(e.newState==='open')} className="column-filter" ref={panel}>
      <input type="search" aria-label={tr("Werte suchen")} placeholder={tr("Werte suchen …")} value={query} onChange={e=>setQuery(e.target.value)}/>
      <button onClick={()=>choose()}>{tr("Alle Werte")}</button>
      {matching.slice(0,150).map(v=><button key={v} title={v} aria-pressed={value===v} onClick={()=>choose(v)}>{v || '(leer)'}</button>)}
      {!matching.length && <small>{tr("Keine Treffer")}</small>}
      {matching.length>150 && <small>{tr("Weitere Werte über die Suche")}</small>}
    </div>
  </>
}
export default function TablePreview({ file, text, remember }: { file: File; text: string; remember:boolean }) {
  const notes = usePointNotes('cell',text,remember)
  const [onlyNotes,setOnlyNotes] = useState(false)
  if (onlyNotes && !notes.values.size) setOnlyNotes(false)
  const markedRows = useMemo(()=>new Set([...notes.values.keys()].map(id=>Number(id.split(':')[0]))),[notes.values])
  const [raw, setRaw] = useState(false)
  const [reveal,setReveal] = useState(false)
  const [start, setStart] = useState(0)
  const [query,setQuery] = useState('')
  const [filters,setFilters] = useState<Record<number,string>>({})
  const [order,setOrder] = useState<{i:number;sign:number}>()
  const scroll = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const { data, columns } = useMemo(() => parseTable(text, /\.tsv$/i.test(file.name)), [file, text])
  const [head,setHead] = useState(() => headerRows(data))
  const indices = Array.from({ length: Math.min(columns,100) },(_,i)=>i)
  const title = head === 2 ? data[0].find(Boolean) : undefined
  const names = head ? data[head-1] : []
  const privateColumns = useMemo(() => privateColumnsOf(data),[data])
  const indexed = useMemo(()=>hasRowIndex(data,head),[data,head])
  const heading = (i:number) => names[i]?.trim() || (indexed && i===0 ? 'Index' : tr("Spalte ")+(i+1))
  const types = indices.map(i => {
    const values = data.slice(head,head+32).map(r=>r[i]).filter(Boolean)
    const type = values.length ? cellType(values[0]) : 'text'
    return values.every(v => cellType(v)===type) ? type : 'text'
  })
  const rows = useMemo(() => {
    let list = data.slice(head).map((cells,i) => ({ index: i+1, cells: !privateColumns.size || reveal ? cells :
      cells.map((v,j) => privateColumns.has(j) && v ? hidden : v) }))
    if (onlyNotes && markedRows.size) list=list.filter(row=>markedRows.has(row.index+head-1))
    for (const [i,value] of Object.entries(filters)) {
      list = list.filter(row=>(row.cells[Number(i)] ?? '')===value)
    }
    const q = query.trim().toLocaleLowerCase()
    if (q) list = list.filter(row => row.cells.some(s => s.toLocaleLowerCase().includes(q)))
    if (order) list.sort((a,b) => {
      const x = a.cells[order.i] || '', y = b.cells[order.i] || ''
      if (!x || !y) return Number(!x)-Number(!y)
      return order.sign*compareCells(x,y)
    })
    return list
  },[data,head,query,order,reveal,privateColumns,filters,onlyNotes,markedRows])
  const move = (offset: number) => { setStart(offset); if (scroll.current) scroll.current.scrollTop = 0 }
  const clearSearch = () => {
    setQuery('')
    move(0)
    search.current?.focus()
  }
  const filter = (i:number,value?:string) => {
    const next = {...filters}
    if (value===undefined) delete next[i]
    else next[i] = value
    setFilters(next)
    move(0)
  }
  const viewLabel = raw ? tr("Tabelle") : tr("Quelltext")
  return <section className="table-preview" aria-label={tr("Tabellenvorschau")}>
    <div className="table-tools">
      {title && <strong>{title}</strong>}
      {!raw && <>
        <div className="table-search">
          <label><Search size={15} aria-hidden="true"/>
            <input ref={search} aria-label={tr("Zeilen filtern")} placeholder={tr("Filtern …")} value={query}
              onChange={e => {setQuery(e.target.value); move(0)}}
              onKeyDown={e => {
                if (e.key==='Escape' && query && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  e.stopPropagation()
                  clearSearch()
                }
              }}/>
          </label>
          {query && <button className="tool" type="button" aria-label={tr("Filter löschen")} title={tr("Filter löschen")} onClick={clearSearch}><X size={15}/></button>}
        </div>
        <label className="table-header-mode">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
            {head>0 && <rect x="1.5" y="2" width="13" height={head*4} fill="var(--accent)" fillOpacity=".45" stroke="none"/>}
            <rect x="1.5" y="2" width="13" height="12" rx="1.5"/>
            <path d="M1.5 6H14.5M1.5 10H14.5"/>
            <path d={head===2?'M8 6V14':'M8 2V14'}/>
          </svg>
          <select aria-label={tr("Kopfzeile")} value={head} onChange={e => {setHead(Number(e.target.value));setFilters({});setOrder(undefined);move(0)}}>
            <option value="0">{tr("Ohne Kopfzeile")}</option><option value="1">{tr("Kopfzeile")}</option>{data.length>1 && <option value="2">{tr("Titel + Kopfzeile")}</option>}
          </select>
          <ChevronDown size={14} aria-hidden="true"/>
        </label>
      </>}
      {!!privateColumns.size && <button className="button" onClick={()=> {setReveal(!reveal);setFilters({});move(0);setRaw(false)}}>{reveal?tr("Werte verbergen"):tr("Verborgene Werte zeigen")}</button>}
      {!raw && !!notes.values.size && <button className="button" aria-pressed={onlyNotes} onClick={()=>{setOnlyNotes(!onlyNotes);move(0)}}>
        {onlyNotes ? tr("Alle Zeilen") : tr("Markierte Zeilen")} · {markedRows.size}</button>}
      {!raw && Object.entries(filters).map(([i,v])=><button key={i} className="button active-filter" onClick={()=>filter(Number(i))}>
        {heading(Number(i))} = {v || '(leer)'} <X size={14}/></button>)}
      {(!privateColumns.size || reveal) && <button className="tool table-mode" aria-label={viewLabel} title={viewLabel} onClick={() => setRaw(!raw)}>{raw ? <Table2 size={17}/> : <CodeXml size={18}/>}</button>}
    </div>
    {file.size > 2 * 1024 * 1024 && <p role="status">{tr("Die Vorschau zeigt nur die ersten 2 MiB.")}</p>}
    {!raw && columns > indices.length && <p role="status">{tr("Die Vorschau zeigt die ersten 100 Spalten.")}</p>}
    {raw ? <div className="text-preview"><article><pre>{text}</pre></article></div> : <>
      <div className="table-scroll data-grid" tabIndex={0} ref={scroll}>
        {!columns ? <p>{tr("Leere Tabelle")}</p> : <table aria-label={file.name} ref={el => {
          if (el) printTables.set(el,{title,rows:[...(head?[names]:[]), ...rows.map(r=>r.cells)],heading:!!head})
        }}>
          <thead><tr>{!indexed && <th scope="col">#</th>}{indices.map(i => <th scope="col" key={i} aria-sort={order?.i===i ? order.sign===1 ? 'ascending':'descending':'none'}>
            <div className="column-heading"><button title={tr("Aufsteigend, absteigend oder in Dateireihenfolge sortieren")} onClick={() => {setOrder(order?.i!==i ? {i,sign:1} : order.sign===1 ? {i,sign:-1} : undefined);move(0)}}>
              <small aria-hidden="true">{{number:'#',boolean:'T/F',date:'D',text:'Aa'}[types[i]]}</small>{heading(i)}
              {order?.i!==i ? <ArrowUpDown size={13}/> : (order.sign===1 ? <ArrowUp size={13}/> : <ArrowDown size={13}/>)}
            </button>
            {(!privateColumns.has(i) || reveal) && <ColumnFilter name={heading(i)} data={data} column={i} head={head} value={filters[i]} change={v=>filter(i,v)}/>}
            </div></th>)}</tr></thead>
          <tbody>{rows.slice(start,start+100).map(row =>
            <tr key={row.index}>{!indexed && <th scope="row">{row.index}</th>}{indices.map(i => {
              const id = (head+row.index-1)+':'+i
              const guarded = privateColumns.has(i)
              const active = !guarded && notes.values.has(id)
              const edit = (el:HTMLElement)=>notes.edit(id,el,heading(i)+tr(" · Zeile ")+row.index)
              return <td className={indexed && i===0 ? 'number index-cell' : types[i]} key={i}
                title={guarded ? undefined : active ? notes.values.get(id) || tr("Kommentar öffnen") : row.cells[i]}
                data-marked={active || undefined} onClick={active ? e=>edit(e.currentTarget) : undefined}
                onDoubleClick={guarded || active ? undefined : e=>{getSelection()?.removeAllRanges();edit(e.currentTarget)}}>
                {!reveal && guarded && row.cells[i] ? <SecretValue value={data[head+row.index-1][i]}/> : row.cells[i]}
              </td>
            })}</tr>)}</tbody>
        </table>}
      </div>
      <footer>{rows.length.toLocaleString(language())}{rows.length!==data.length-head && tr(" von ")+(data.length-head).toLocaleString(language())} {tr("Zeilen ·")} {columns} {tr("Spalten")}
        <span>{tr("Doppelklick auf eine Zelle für eine Notiz")}</span>
        {rows.length>100 && <div>
          <button className="tool" aria-label={tr("Vorherige Zeilen")} disabled={!start} onClick={() => move(start-100)}><ChevronLeft size={16}/></button>
          {start+1}–{Math.min(rows.length,start+100)}
          <button className="tool" aria-label={tr("Nächste Zeilen")} disabled={start+100>=rows.length} onClick={() => move(start+100)}><ChevronRight size={16}/></button>
        </div>}
      </footer>
    </>}
    {notes.dialog}
  </section>
}
