import { tr } from '../locale'
import { useEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { OcrPage } from '../model/ocr'

export function CorrectionDialog({read,save,close}:{read:OcrPage;save:(result:OcrPage)=>void;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [lines,setLines]=useState(read.lines)
  useEffect(()=>dialog.current!.showModal(),[])
  return <dialog className="dialog corrections" ref={dialog} onClose={close} aria-labelledby="ocr-heading">
    <header><h2 id="ocr-heading">{tr("Erkannten Text korrigieren")}</h2>
      <button className="tool" aria-label={tr("Schließen")} onClick={close}><X size={16}/></button></header>
    <p>{tr("Die Korrektur ändert den durchsuchbaren Text im PDF. Das Bild bleibt unverändert.")}</p>
    <section>{lines.map((line,i)=><div key={i}>{line.words.map(({text},j)=>
      <input key={j} aria-label={tr("Zeile ")+(i+1)+tr(", Wort ")+(j+1)} value={text} size={Math.min(45,Math.max(3,text.length+1))}
        onChange={e=>{
          const value=e.target.value
          setLines(lines.map((l,k)=>k===i?{words:l.words.map((word,n)=>n===j?{...word,text:value}:word)}:l))
        }}/>)}</div>)}</section>
    <footer><button className="button" onClick={close}>{tr("Abbrechen")}</button>
      <button className="button is-primary" disabled={lines===read.lines} onClick={()=>{
        save({...read,lines:lines.map(l=>({words:l.words.filter(w=>w.text.trim())})).filter(l=>l.words.length)})
        close()
      }}><Check size={16}/>{tr("Übernehmen")}</button></footer>
  </dialog>
}
