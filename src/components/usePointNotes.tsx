import { tr } from '../locale'
import { useLayoutEffect, useState } from 'react'
import { MarkNote } from './MarkNote'
import { useNoteKey } from './useNoteKey'

// Persist only the original row/column coordinates or the playback time.
// Cell contents, file names and paths are never used as storage keys.
export function usePointNotes(kind:'time'|'cell', identity:string, remember:boolean) {
  const key = useNoteKey(remember,kind,identity)
  const [values,setValues] = useState(new Map<string,string>())
  const [popup,setPopup] = useState<{id:string;anchor:DOMRect;label:string}>()
  const [failed,setFailed] = useState(false)
  useLayoutEffect(()=>{
    if (!key) return
    try {
      const pairs:unknown = JSON.parse(localStorage.getItem(key) || '[]')
      if (Array.isArray(pairs)) setValues(new Map(pairs.filter(p=>Array.isArray(p) && typeof p[0]==='string' &&
        /^\d+(:\d+)?$/.test(p[0]) && typeof p[1]==='string')))
    } catch {setFailed(true)}
  },[key])
  function save(note?:string) {
    if (!popup) return
    const next = new Map(values)
    if (note===undefined) next.delete(popup.id)
    else next.set(popup.id,note)
    setValues(next)
    if (!key) return
    try {
      if (next.size) localStorage.setItem(key,JSON.stringify([...next]))
      else localStorage.removeItem(key)
    } catch {setFailed(true)}
  }
  const edit = (id:string,element:HTMLElement,label:string) => {
    setPopup({id,anchor:element.getBoundingClientRect(),label})
  }
  const dialog = <>
    {failed && <small role="alert">{tr("Notizen nur für diese Sitzung.")}</small>}
    {popup && <MarkNote key={popup.id} anchor={popup.anchor} note={values.get(popup.id) ?? ''}
      label={popup.label} onSave={save} onRemove={values.has(popup.id) ? ()=>save() : undefined}
      onClose={()=>setPopup(undefined)} />}
  </>
  return {values,edit,dialog}
}
