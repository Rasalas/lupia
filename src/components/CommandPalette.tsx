import { tr } from '../locale'
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { MenuItem } from './Menu'

export function CommandPalette({items,close}:{items:MenuItem[];close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [query,setQuery]=useState('')
  const [index,setIndex]=useState(0)
  const actions=items.filter((item):item is Exclude<MenuItem,string>=>item!=='separator' && !item.disabled &&
    !item.danger && item.label.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(()=>{dialog.current!.showModal(); dialog.current!.querySelector('input')!.focus()},[])
  useEffect(()=>{
    dialog.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  },[index,query])
  const run=(i:number)=>{
    const action=actions[i]
    if (!action) return
    dialog.current!.close()
    close()
    action.run()
  }
  return <dialog className="dialog command-palette" ref={dialog} onClose={close} aria-label={tr("Befehl suchen")}>
    <label><Search size={17}/><input aria-label={tr("Befehl suchen")} role="combobox" aria-controls="commands" aria-expanded="true"
      aria-activedescendant={actions[index]?'command-'+index:undefined} placeholder={tr("Befehl suchen")} value={query}
      onChange={e=>{setQuery(e.target.value); setIndex(0)}} onKeyDown={e=>{
        if (e.key==='Enter') {e.preventDefault();run(index)}
        if (actions.length && (e.key==='ArrowDown'||e.key==='ArrowUp')) {
          e.preventDefault()
          setIndex((index+(e.key==='ArrowDown'?1:-1)+actions.length)%actions.length)
        }
      }}/></label>
    <div role="listbox" id="commands" aria-label={tr("Befehle")}>
      {actions.map((a,i)=><button role="option" aria-selected={i===index} key={i} id={'command-'+i} tabIndex={-1}
        onClick={()=>run(i)}>{a.label}<kbd>{a.shortcut}</kbd></button>)}
      {!actions.length && <p role="status">{tr("Kein passender Befehl")}</p>}
    </div>
  </dialog>
}
