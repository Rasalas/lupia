import { tr } from '../locale'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { NotebookPen, Trash2, X } from 'lucide-react'
import { MarkNote } from './MarkNote'
import { SelectionActions } from './SelectionActions'
import { chord, readBindings } from './Shortcuts'

interface Mark { chapter?:number; start: number; end: number; quote: string; note: string }
function rangeFor(root: HTMLElement, mark: Mark) {
  const range = document.createRange()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let pos = 0
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const next = pos + n.textContent!.length
    if (pos <= mark.start && mark.start < next) range.setStart(n, mark.start - pos)
    if (pos < mark.end && mark.end <= next) {
      range.setEnd(n, mark.end - pos)
      if (range.toString() === mark.quote) return range
      return
    }
    pos = next
  }
}

// Decorate individual text runs, including mixed emphasis and wrapped lines.
// Restore the exact nodes React owns before changing the rendered document.
function decorate(root: HTMLElement, marks: Mark[], chapter?:number) {
  if (!marks.length) return
  const full = root.textContent ?? ''
  const valid = marks.map((m,i)=>({...m,i})).filter(m=>m.chapter===chapter && full.slice(m.start,m.end)===m.quote).reverse()
  if (!valid.length) return
  const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  const originals = new Map<Element,Node>()
  const focusable = new Set<number>()
  let offset = 0
  for (let node=walker.nextNode(); node; node=walker.nextNode()) {
    const text = node.textContent!
    const start = offset
    offset += text.length
    const hits = valid.filter(m=>m.end>start && m.start<offset)
    if (!hits.length || !text.trim()) continue
    const cuts = [...new Set([start,offset,...hits.flatMap(m=>[Math.max(m.start,start),Math.min(m.end,offset)])])].sort((a,b)=>a-b)
    const span = document.createElement('span')
    for (let k=1;k<cuts.length;k++) {
      const hit = hits.find(m=>m.start<=cuts[k-1] && m.end>=cuts[k])
      const value = text.slice(cuts[k-1]-start,cuts[k]-start)
      if (!hit) { span.append(value); continue }
      const part = document.createElement('mark')
      part.dataset.mark = String(hit.i)
      // One tab stop per highlight, even across several styled text runs.
      part.tabIndex = focusable.has(hit.i) ? -1 : 0
      focusable.add(hit.i)
      part.setAttribute('role','button')
      part.textContent = value
      part.title = tr("Kommentar öffnen")
      span.append(part)
    }
    originals.set(span,node)
  }
  originals.forEach((node,span)=>node.parentNode!.replaceChild(span,node))
  return () => originals.forEach((node,span)=>span.replaceWith(node))
}


interface Options {
  article: RefObject<HTMLElement|null>
  scroll: RefObject<HTMLElement|null>
  content: ReactNode
  storageKey?: string
  disabled?: boolean
  chapter?: number
  chapters?: {label:string}[]
  jump?: (chapter:number,mark:number)=>void
}

export function useReaderMarks({article,scroll,content,storageKey,disabled,chapter,chapters,jump}:Options) {
  const [marks,setMarks] = useState<Mark[]>([])
  const [open,setOpen] = useState(false)
  const [error,setError] = useState(false)
  const notes = useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    if (!storageKey) return
    try {
      const values = JSON.parse(localStorage.getItem(storageKey) || '[]')
      if (Array.isArray(values)) setMarks(values.filter(m => Number.isInteger(m?.start) && m.start >= 0 &&
        m.end > m.start && typeof m.quote === 'string' && typeof m.note === 'string' &&
        (chapters ? Number.isInteger(m.chapter) && chapters[m.chapter] : m.chapter===undefined)))
    } catch { setError(true) }
  },[storageKey,chapters])
  const [popup,setPopup] = useState<{i:number;anchor:DOMRect;target:HTMLElement}>()
  useLayoutEffect(() => {
    if (!disabled && article.current) return decorate(article.current,marks,chapter)
  }, [marks,disabled,content,chapter,article])
  function mark(note: boolean) {
    const root = article.current!
    const sel = getSelection()
    if (!root || disabled || !sel?.rangeCount || sel.isCollapsed) return
    const range = sel.getRangeAt(0)
    if (!root.contains(range.commonAncestorContainer) || !range.toString().trim()) return
    const before = document.createRange()
    before.selectNodeContents(root)
    before.setEnd(range.startContainer,range.startOffset)
    const start = before.toString().length
    const quote = range.toString()
    const end = start+quote.length
    const existing = marks.findIndex(m=>m.chapter===chapter && m.start===start && m.end===end)
    if (existing < 0) update([...marks,{chapter,start,end,quote,note:''}])
    sel.removeAllRanges()
    if (note) {
      setOpen(true)
      requestAnimationFrame(() => notes.current?.querySelectorAll('textarea')[existing < 0 ? marks.length : existing]?.focus())
    }
  }
  useEffect(() => {
    if (disabled) return
    const root = article.current
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.defaultPrevented || document.querySelector('dialog[open],[role=menu]') ||
          (e.target as Element)?.closest?.('input,textarea,select,[contenteditable]')) return
      const target = (e.target as Element)?.closest?.<HTMLElement>('mark[data-mark]')
      if (target && root?.contains(target) && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        const i = Number(target.dataset.mark)
        if (e.key==='Delete' || e.key==='Backspace') {
          e.preventDefault()
          remove(i)
          return
        }
        if (e.key==='Enter' || e.key===' ') {
          e.preventDefault()
          setPopup({i,anchor:target.getBoundingClientRect(),target})
          return
        }
      }
      const combo = chord(e)
      if (!combo) return
      const bindings = readBindings()
      if (combo === bindings.notes) setOpen(value=>!value)
      else if (combo === bindings.note || combo === bindings.highlight) mark(combo === bindings.note)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown',key)
    return () => window.removeEventListener('keydown',key)
  })
  function update(items: Mark[]) {
    setMarks(items)
    if (!storageKey) return
    try {
      if (items.length) localStorage.setItem(storageKey,JSON.stringify(items))
      else localStorage.removeItem(storageKey)
    } catch { setError(true) }
  }
  function remove(index: number) {
    update(marks.filter((_,i)=>i!==index))
  }
  const click = (e:MouseEvent) => {
    const el = (e.target as Element).closest<HTMLElement>('mark[data-mark]')
    if (!el || !getSelection()?.isCollapsed) return
    e.preventDefault()
    e.stopPropagation()
    const anchor = [...el.getClientRects()].find(r=>r.top<=e.clientY && r.bottom>=e.clientY) ?? el.getBoundingClientRect()
    setPopup({i:Number(el.dataset.mark),anchor,target:el})
  }
  const button = !disabled && <button className="button" aria-label={tr("Markierungen und Notizen")} aria-pressed={open}
    onClick={()=>setOpen(!open)}><NotebookPen size={15}/>{marks.length || tr("Notizen")}</button>
  const actions = !disabled && <>
    {popup && marks[popup.i]?.chapter===chapter && marks[popup.i] && <MarkNote anchor={popup.anchor} note={marks[popup.i].note} onClose={()=>setPopup(undefined)}
      onRemove={()=>remove(popup.i)} onEscape={()=>popup.target.focus({preventScroll:true})}
      onSave={note=>update(marks.map((m,i)=>popup.i===i ? {...m,note} : m))} />}
    <SelectionActions reader onMark={action=>mark(action === 'note')} />
  </>
  const panel = open && !disabled && <aside ref={notes} className="reader-notes"><header>{tr("Notizen")}<button className="tool" aria-label={tr("Notizen schließen")} onClick={() => setOpen(false)}><X size={15}/></button></header>
      <small>{storageKey && !error ? (chapters ? tr("Lokal für dieses Buch gespeichert.") : tr("Lokal für diese Textversion gespeichert.")) : tr("Nur für diese Sitzung.")}</small>
      {!marks.length && <p>{tr("Wähle im Text eine Stelle aus, um sie zu markieren.")}</p>}
      {marks.map((mark,i) => <div key={i}>
        <button className="tool" aria-label={tr("Markierung entfernen")} onClick={() => remove(i)}><Trash2 size={15}/></button>
        {mark.chapter!==undefined && <small>{mark.chapter+1} · {chapters?.[mark.chapter]?.label}</small>}
        <button className="text-quote"  onClick={() => {
          const el = scroll.current!
          if (mark.chapter!==undefined && jump) jump(mark.chapter,i)
          else {
            const r = rangeFor(article.current!,mark)
            if (r) el.scrollTop += r.getBoundingClientRect().top-el.getBoundingClientRect().top-85
          }
          if (el.clientWidth < 440) setOpen(false)
        }}>{mark.quote}</button>
        <textarea aria-label={tr("Kommentar")} placeholder={tr("Kommentar hinzufügen …")} value={mark.note}
          onChange={e => update(marks.map((m,k) => i===k ? {...m,note:e.target.value} : m))}/>
      </div>)}
    </aside>
  return {button,click,actions,panel,close:()=>setOpen(false)}
}
