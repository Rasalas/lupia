import { tr } from '../locale'
import { useLayoutEffect, useRef, useState } from 'react'
import { Binary, Braces, CalendarDays, Hash, KeyRound, Link2, Shapes, ToggleLeft, Type } from 'lucide-react'
import type { Column, SqlTable } from '../model/schema'
import { sensitive } from '../model/privacy'
import { SecretValue } from './SecretValue'

function typeIcon(type:string) {
  const keyword = /^\w+/.exec(type)?.[0].toLowerCase() ?? ''
  if (/^(?:small|tiny|big|medium)?int(?:eger|[248])?$|^(?:numeric|decimal|number|money|float\d*|double|real|bigserial|serial|smallserial)$/.test(keyword)) return Hash
  if (/^(?:date|datetime\d*|time|timetz|timestamp|timestamptz|year|interval)$/.test(keyword)) return CalendarDays
  if (/^(?:bool|boolean)$/.test(keyword)) return ToggleLeft
  if (/^(?:jsonb?|xml)$/.test(keyword)) return Braces
  if (/^(?:bytea|binary|varbinary|\w*blob)$/.test(keyword)) return Binary
  if (/^(?:n?char|character|n?varchar2?|\w*text|clob|string|enum|uuid)$/.test(keyword)) return Type
  return Shapes
}

function details(column:Column) {
  const ref = column.reference
  return {
    type:column.type || tr("Typ unbekannt"),
    constraints:[column.primary && tr("Primärschlüssel"),column.required && 'NOT NULL'].filter(Boolean).join(' · '),
    target:ref && [ref.table,ref.column].filter(Boolean).join('.'),
  }
}

interface Props {table:SqlTable;tables:SqlTable[];select:(name:string)=>void;reveal:boolean}

export default function SqlData({table,tables,select,reveal}:Props) {
  const [page,setPage]=useState(0)
  const start=Math.min(page,Math.max(0,Math.ceil(table.rows.length/50)-1))*50
  const [active,setActive] = useState<{column:Column;button:HTMLButtonElement}>()
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    if (!active) return
    const el = panel.current!
    const box = active.button.getBoundingClientRect()
    el.showPopover()
    const {width,height} = el.getBoundingClientRect()
    el.style.left = Math.max(8,Math.min(innerWidth-width-8,box.left-6))+'px'
    el.style.top = Math.max(8,Math.min(innerHeight-height-8,box.bottom+8))+'px'
    const close = ()=>el.hidePopover()
    window.addEventListener('resize',close)
    return ()=>window.removeEventListener('resize',close)
  },[active])
  const meta = active && details(active.column)
  const target = active?.column.reference?.table
  const types = table.columns.map(c=>typeIcon(c.type))
  return <>
    <div className="table-scroll sql-grid" tabIndex={0} onScroll={()=>panel.current?.hidePopover()}>
      <table aria-label={table.name}>
        <thead><tr><th scope="col">#</th>{table.columns.map((column,i)=>{
          const Icon = types[i]
          const {type,constraints,target} = details(column)
          const hint = [type,constraints,target && tr("Verweis auf ")+target].filter(Boolean).join(' · ')
          return <th scope="col" key={i}>
            <button title={hint} aria-label={column.name} aria-description={hint} aria-expanded={active?.column===column}
              onClick={e=>setActive({column,button:e.currentTarget})}>
              <Icon size={15} className={'sql-type '+(Icon===Hash ? 'number' : Icon===Type ? 'text' : 'other')}/>
              {column.name}
              {column.primary && <KeyRound size={13} className="sql-key"/>}
              {column.reference && <Link2 size={14} className="sql-reference"/>}
            </button>
          </th>
        })}</tr></thead>
        <tbody>{table.rows.slice(start,start+50).map((row,i)=><tr key={i}><th scope="row">{start+i+1}</th>
          {row.map((cell,j)=><td key={j} className={types[j]===Hash ? 'number' : undefined}>
            {cell===null ? <em>NULL</em> : cell===undefined ? <em title={tr("Im INSERT nicht angegeben")}>–</em> :
              !reveal && sensitive(table.columns[j].name) ? <SecretValue value={cell}/> : cell}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <footer className="sql-count">{table.rows.length
      ? (table.rows.length===1000 ? tr("Erste 1.000 Zeilen") : table.rows.length===1 ? tr("1 Zeile") : table.rows.length+tr(" Zeilen"))+tr(" aus INSERT")
      : tr("Keine lesbaren INSERT-Zeilen")} · {table.columns.length} {table.columns.length===1 ? tr("Spalte") : tr("Spalten")}{table.rows.length>50 && <>
        <button className="tool" aria-label={tr("Vorherige Zeilen")} disabled={!start} onClick={()=>setPage(start/50-1)}>‹</button>
        {start+1}–{Math.min(start+50,table.rows.length)}
        <button className="tool" aria-label={tr("Nächste Zeilen")} disabled={start+50>=table.rows.length} onClick={()=>setPage(start/50+1)}>›</button>
      </>}</footer>
    <div className="sql-detail" popover="auto" ref={panel} onToggle={e=>{if(e.newState==='closed') setActive(undefined)}}>
      {active && meta && <>
        <strong>{active.column.name}</strong>
        <code>{meta.type}</code>
        {meta.constraints && <span>{meta.constraints}</span>}
        {target && <div>{tr("Verweis auf")} {tables.some(t=>t.name.toLowerCase()===target.toLowerCase())
          ? <button className="reference-link" onClick={()=>{panel.current?.hidePopover();select(target)}}>{meta.target}</button>
          : meta.target}</div>}
      </>}
    </div>
  </>
}
