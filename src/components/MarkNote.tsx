import { tr } from '../locale'
import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Check, MessageSquare, Trash2 } from 'lucide-react'

interface Props {
  label?:string
  onRemove?:()=>void
  onEscape?:()=>void
  anchor: DOMRect
  note: string
  onSave: (note: string) => void
  onClose: () => void
}

export function MarkNote({anchor,note,onSave,onClose,label,onRemove,onEscape}: Props) {
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const remove = () => {
    if (!onRemove) return
    onRemove()
    onClose()
  }
  const finish = (explicit=false) => {
    const value = field.current!.value.trim()
    if (value !== note || (explicit && label)) onSave(value)
    onClose()
  }
  useLayoutEffect(() => {
    const el = box.current!
    const {width,height} = el.getBoundingClientRect()
    el.style.left = Math.max(8,Math.min(innerWidth-width-8,anchor.left+anchor.width/2-width/2))+'px'
    const top = anchor.bottom+8+height <= innerHeight-8 ? anchor.bottom+8 : anchor.top-height-8
    el.style.top = Math.max(8,Math.min(innerHeight-height-8,top))+'px'
    field.current!.focus({preventScroll:true})
  },[anchor])
  useLayoutEffect(() => {
    const outside = (e:Event) => { if (!box.current?.contains(e.target as Node)) finish() }
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('scroll',outside,true)
    const resize = ()=>finish()
    window.addEventListener('resize',resize)
    return () => {
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('scroll',outside,true)
      window.removeEventListener('resize',resize)
    }
  })
  return createPortal(<div ref={box} className="mark-note" role="dialog" aria-label={tr("Kommentar zur Markierung")}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if (e.nativeEvent.isComposing) return
      if (e.key==='Escape') {
        e.preventDefault()
        onClose()
        onEscape?.()
      }
      if (e.target !== field.current && onRemove && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey &&
          (e.key==='Delete' || e.key==='Backspace')) {
        e.preventDefault()
        if (!e.repeat) remove()
      }
      if (e.key==='Enter' && (e.metaKey || e.ctrlKey)) finish(true)
    }}>
    <header><MessageSquare size={15}/><span>{label || tr("Kommentar")}</span>
      {onRemove && <button className="tool mark-remove" aria-label={tr("Markierung entfernen")} title={tr("Markierung und Kommentar entfernen")} onClick={remove}><Trash2 size={15}/></button>}
      <button className="tool" aria-label={tr("Kommentar übernehmen")} title={tr("Übernehmen")} onClick={()=>finish(true)}><Check size={17}/></button>
    </header>
    <textarea ref={field} rows={Math.min(8, Math.max(2, note.split('\n').reduce((n,s)=>n+Math.max(1, Math.ceil(s.length/36)),0)))}
      aria-label={tr("Kommentar zur Markierung")} placeholder={tr("Kommentar hinzufügen …")} defaultValue={note} />
  </div>,document.body)
}
