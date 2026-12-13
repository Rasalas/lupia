import { tr } from '../locale'
import { lazy, Suspense, useEffect, useRef, useMemo, useState } from 'react'
import { codeLanguages } from '../model/folder'
import SqlData from './SqlData'
import type { CodeProps } from './Code'
import { protectedSource, maskToken, prettyJson, sensitive, hidden } from '../model/privacy'
import type { SqlTable } from '../model/schema'

const Code = lazy(() => import('./Code'))
const HtmlPreview = lazy(() => import('./HtmlPreview'))
const SchemaPreview = lazy(() => import('./SchemaPreview'))

export default function SourcePreview({ file, text }: { file: File; text: string }) {
  const ext = file.name.split('.').at(-1)!.toLowerCase()
  const language = codeLanguages[ext]
  const html = /^html?$/.test(ext)
  const json = /^jsonc?$/.test(ext)
  const sql = ext === 'sql'
  const [tables, setTables] = useState<SqlTable[]>([])
  const [mode, setMode] = useState(html ? 'html' : sql ? 'loading' : json ? 'pretty' : 'source')
  const [reveal, setReveal] = useState(false)
  const limit = sql ? 16 : 2
  const {masked,secrets} = useMemo(() => protectedSource(text, ext), [text, ext])
  const protectedSql = sql && tables.some(t => t.columns.some(c => sensitive(c.name)))
  const shown = useMemo(() => reveal ? text : protectedSql ? text.replace(/'(?:''|\\[\s\S]|[^'\\])*(?:'|$)/g, "'"+hidden+"'") : masked,[text,masked,reveal,protectedSql])
  const code = useMemo(() => mode === 'pretty' ? prettyJson(shown) : shown, [mode, shown])
  useEffect(() => {
    if (!sql) return
    const worker = new Worker(new URL('../model/schema.worker.ts', import.meta.url), { type: 'module' })
    const done = (result: SqlTable[]) => {
      worker.terminate()
      setTables(result)
      const graph = result.length && result.length <= 160 && result.reduce((n,t) => n+t.columns.length,0) <= 4800 &&
        result.reduce((n,t) => n+t.columns.filter(c => c.reference).length,0) <= 320
      setMode(graph ? 'graph' : result.length ? '0' : 'source')
    }
    worker.onmessage = event => done(event.data)
    worker.onerror = () => done([])
    worker.postMessage(text)
    return () => worker.terminate()
  }, [text, sql])
  const graph = tables.length > 0 && tables.length <= 160 && tables.reduce((n,t) => n+t.columns.length,0) <= 4800 &&
    tables.reduce((n,t) => n+t.columns.filter(c => c.reference).length,0) <= 320
  const guarded = protectedSql || masked !== text
  const needsScript = html && /<script[\s>]/i.test(text) && /(?:loading|unpacking|wird geladen|id=["'](?:root|app)["']>\s*<\/)/i.test(text)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => { tabs.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline:'nearest' }) }, [mode])
  const current = tables[Number(mode)]
  const select = (name: string) => {
    const index = tables.findIndex((t) => t.name.toLowerCase() === name.toLowerCase())
    if (index >= 0) setMode(String(index))
  }
  const tab = (id: string, label: string) => <button key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
  const large = code.length > (json ? 1024 : 256) * 1024
  return <section className="source-preview" aria-label={tr("Dateivorschau")}>
    {(html || json || guarded || tables.length > 0) && <div className="source-tabs" role="group" aria-label={tr("Darstellung")}>
      {html && tab('html', tr("Vorschau"))}
      {json && text.length <= 1024 * 1024 && tab('pretty',tr("Formatiert"))}
      {graph && tab('graph', tr("Beziehungen"))}
      {(html || json || sql) && tab('source', tr("Quelltext"))}
      {guarded && <button className="reveal-values" onClick={() => setReveal(!reveal)}>{reveal ? tr("Werte verbergen") : tr("Verborgene Werte zeigen")}</button>}
      {tables.length > 0 && <div className="table-tabs" ref={tabs} onWheel={e => {
        if (Math.abs(e.deltaY)>Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
      }}>{tables.map((table, i) => tab(String(i), table.name))}</div>}
    </div>}
    {file.size > limit * 1024 * 1024 && <p role="status">{tr("Die Vorschau berücksichtigt nur die ersten")} {limit} MiB.</p>}
    {mode === 'loading' && <p role="status">{tr("Tabellen und Beziehungen werden gelesen …")}</p>}
    {mode === 'html' && needsScript && <p role="status">{tr("Diese Seite benötigt vermutlich JavaScript. Die lokale Vorschau führt keine Skripte aus.")} <button className="button" onClick={() => setMode('source')}>{tr("HTML ansehen")}</button></p>}
    <Suspense fallback={<p className="preview-message">{tr("Wird formatiert …")}</p>}>
      {mode === 'loading' ? null : mode === 'html' ? <HtmlPreview text={text} /> :
        mode === 'graph' ? <SchemaPreview tables={tables} select={select} /> :
        current ? <SqlData key={mode} table={current} tables={tables} select={select} reveal={reveal}/> : <div className="source-code" tabIndex={0}>
          {large ? <PagedCode text={code} language={language} secrets={reveal ? undefined : secrets}/> : <Code text={code} language={language} secrets={reveal ? undefined : secrets} />}
        </div>}
    </Suspense>
  </section>
}

function PagedCode({ text, language, secrets }: CodeProps) {
  const sections = useMemo(() => {
    const offsets = [0]
    while (offsets.at(-1)! < text.length) {
      let end = Math.min(offsets.at(-1)!+64000,text.length)
      if (secrets?.size && end < text.length) {
        const start = end-64
        for (const match of text.slice(start,end+64).matchAll(maskToken)) {
          const at = start+match.index
          if (at < end && at+match[0].length > end) end = at
        }
      }
      const line = text.lastIndexOf('\n',end-1)+1
      offsets.push(end < text.length && line > offsets.at(-1)!+32000 ? line : end)
    }
    return offsets
  },[text,secrets])
  const [page,setPage] = useState(0)
  const index = Math.min(sections.length-2,page)
  return <>
    <div className="code-pages">{tr("Abschnitt")}
      <select aria-label={tr("Quelltextabschnitt")} value={index} onChange={e=>{setPage(Number(e.target.value)); e.currentTarget.parentElement!.parentElement!.scrollTop=0}}>
        {sections.slice(1).map((_,i)=><option key={i} value={i}>{i+1} {tr("von")} {sections.length-1}</option>)}
      </select>
      <span>{tr("Gedruckt wird der angezeigte Abschnitt.")}</span>
    </div>
    <Code key={index} language={language} secrets={secrets} text={text.slice(sections[index],sections[index+1])}/>
  </>
}
