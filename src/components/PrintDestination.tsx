import { translateLabel, tr } from '../locale'
import { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import { isDesktop, printerOptions, printQueues } from '../desktop'
import { choices, mediaFor, optionLabel, primary, sides, type Capabilities, type DirectJob } from '../model/printers'
import type { Paper } from '../model/print'

const system = !isDesktop || navigator.platform.startsWith('Mac')
export function useDestination(paper:Paper|undefined,preferSystem:boolean) {
  const fallbackLabel = system ? (isDesktop?tr("Systemdialog …"):tr("Drucken …")) : tr("Im PDF-Programm öffnen …")
  const [queues,setQueues]=useState<string[]>()
  const [printer,setPrinter]=useState('')
  const [caps,setCaps]=useState<Capabilities>()
  const [copies,setCopies]=useState('1')
  const [collate,setCollate]=useState(true)
  const [values,setValues]=useState<Record<string,string>>({})
  const [unavailable,setUnavailable]=useState(false)
  useEffect(()=>{
    let live=true
    void printQueues().catch(()=>[]).then(list=>{
      if (!live) return
      setQueues(list)
      setPrinter(preferSystem && system?'':list[0] ?? '')
    })
    return ()=>{live=false}
  },[preferSystem])
  useEffect(()=>{
    if (!printer) return
    let live=true
    void printerOptions(printer).then(result=>{
      if (live) setCaps(result)
    }).catch(()=>{if (live) {setCaps({});setUnavailable(true)}})
    return ()=>{live=false}
  },[printer])
  const media=paper && caps && mediaFor(paper,caps)
  const count=Number(copies)
  const waiting=!queues || (!!printer && !caps)
  const invalid=!!printer && (!Number.isInteger(count) || count<1 || count>99)
  const unsupported=!!(printer && caps && paper && !media)
  const options:Record<string,string>={}
  if (media) options.media=media
  if (count>1) options.Collate=collate?'True':'False'
  function option(name:keyof Capabilities,label:string) {
    const list=choices(caps?.[name]).filter(v=>name!=='Duplex' || Object.hasOwn(sides,v))
    if (list.length<2) return null
    const selected=values[name] ?? primary(caps?.[name])
    const value=list.includes(selected) ? selected : list[0]
    if (name==='Duplex') options.sides=sides[value]
    else options[name]=value
    return <label className="print-row"><span>{label}</span>
      <select value={value} onChange={e=>setValues({...values,[name]:e.target.value})}>
        {list.map(v=><option key={v} value={v}>{Object.hasOwn(optionLabel,v)?translateLabel(optionLabel[v]):v}</option>)}
      </select>
    </label>
  }
  const duplex=option('Duplex','Duplex')
  const color=option('ColorModel',tr("Farbmodus"))
  const quality=option('cupsPrintQuality',tr("Qualität"))
  const tray=option('InputSlot',tr("Papierfach"))
  const stock=option('MediaType',tr("Papierart"))
  const extra=(quality || tray || stock) && <details className="print-extra">
    <summary>{tr("Weitere Druckeroptionen")}</summary>
    {quality}{tray}{stock}
  </details>
  const controls=<div className="print-destination">
    {!!queues?.length && <label className="print-printer"><Printer size={16}/>
      <select aria-label={tr("Drucker")} value={printer} title={printer} onChange={e=>{
        setCaps(undefined); setValues({}); setUnavailable(false); setPrinter(e.target.value)
      }}>
        {queues.map(name=><option key={name} value={name}>{name.replaceAll('_',' ')}</option>)}
        <option value="">{fallbackLabel}</option>
      </select>
    </label>}
    {waiting && <small role="status">{tr("Drucker werden abgefragt …")}</small>}
    {printer && <>
      <label className="print-row"><span>{tr("Kopien")}</span><input type="number" min={1} max={99} value={copies}
        aria-invalid={invalid} onChange={e=>setCopies(e.target.value)}/></label>
      {count>1 && <label className="print-check"><input type="checkbox" checked={collate} onChange={e=>setCollate(e.target.checked)}/>{tr("Sortieren")}</label>}
      {duplex}{color}
      {unavailable && <small>{tr("Geräteoptionen nicht verfügbar. Es gelten die Druckervorgaben.")}</small>}
      {unsupported && <small role="alert">{tr("Dieses Format wird vom Drucker nicht angeboten. Bitte wähle ein anderes Format oder sichere eine PDF.")}</small>}
    </>}
  </div>
  const job:DirectJob|undefined=printer ? {printer,copies:count,options} : undefined
  return {controls,extra,job,duplex:!!options.sides?.startsWith('two-sided'),disabled:waiting || invalid || unsupported,
    label:printer?tr("Drucken"):fallbackLabel,grayscale:/^(Gray|Grayscale|Black)$/.test(options.ColorModel ?? '')}
}
