import { tr } from '../locale'
import { useReaderMarks } from './useReaderMarks'
import { useMagnify } from '../useMagnify'
import { useNoteKey } from './useNoteKey'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { lastPosition, rememberPosition } from '../model/reading'
import Markdown from './Markdown'

export default function TextReader({ text, markdown, remember, clipped, identity }: { identity?:string; text:string; markdown:boolean; remember:boolean; clipped:boolean }) {
  const [raw,setRaw] = useState(false)
  const [up,setUp] = useState(false)
  const scroll = useRef<HTMLElement>(null)
  const [size,setSize] = useState(16)
  useMagnify(scroll,k => setSize(v => Math.min(42,Math.max(11,v*k))))
  const article = useRef<HTMLElement>(null)
  const rich = markdown && text.length <= 256 * 1024
  const content = useMemo(() => rich && !raw ? <Markdown text={text} /> : <pre>{text}</pre>,[text,rich,raw])
  const id = useNoteKey(remember,identity ? 'mail' : rich ? 'md' : 'txt',identity ? identity+text : text)
  const notes = useReaderMarks({article,scroll,content,storageKey:remember ? id : undefined,disabled:raw})
  useLayoutEffect(() => {
    if (!id || !remember) return
    const el = scroll.current!
    const key = id + (raw ? '-raw' : '')
    const position = lastPosition(key)
    el.scrollTop = position ? position.top * (el.scrollHeight-el.clientHeight) : 0
    const save = () => rememberPosition(key,{ index: 0, top: el.scrollTop/Math.max(1,el.scrollHeight-el.clientHeight) })
    window.addEventListener('pagehide',save)
    return () => { save(); window.removeEventListener('pagehide',save) }
  },[id,remember,raw])
  return <div className="reading-area">
    <section className="text-preview" ref={scroll} aria-label={tr("Textvorschau")} tabIndex={0} onScroll={e => setUp(e.currentTarget.scrollTop > 280)}>
      <div className="reading-tools">
        {notes.button}
        {rich && <button className="button" onClick={() => {setRaw(!raw);notes.close()}}>{raw ? tr("Lesen") : tr("Quelltext")}</button>}
      </div>
      {clipped && <p role="status">{tr("Die Vorschau zeigt nur die ersten 2 MiB.")}</p>}
      {markdown && !rich && <p role="status">{tr("Große Markdown-Dateien werden als Quelltext angezeigt.")}</p>}
      <article key={raw?'source':'reader'} ref={article} style={{fontSize:size}} onClickCapture={notes.click}>{content}</article>
      {notes.actions}
      {up && <button className="button go-up" aria-label={tr("Nach oben")} onClick={() => {scroll.current!.scrollTop = 0}}><ArrowUp size={17}/></button>}
    </section>
    {notes.panel}
  </div>
}
