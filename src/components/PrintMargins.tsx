import { translateLabel, tr } from '../locale'
import { useState } from 'react'
import { marginPresets, type PrintSettings, type Margins } from '../model/print'

type Preset = keyof typeof marginPresets | 'custom'
const labels = {top: "Oben",right: "Rechts",bottom: "Unten",left: "Links"}

export function PrintMargins({layout,patch,showMargin,setShowMargin,multiple}:{
  layout:PrintSettings;patch:(change:Partial<PrintSettings>)=>void
  showMargin:boolean;setShowMargin:(value:boolean)=>void;multiple:boolean
}) {
  const {margins,marks,mirror}=layout
  const [preset,setPreset]=useState<Preset>(()=>(Object.keys(marginPresets) as (keyof typeof marginPresets)[]).find(key=>marginPresets[key].values===margins) ?? 'custom')
  const guide=Object.values(margins).some(Boolean) || marks
  return <>
    <label className="print-row"><span>{tr("Ränder")}</span>
      <select value={preset} onChange={event=>{
        const next=event.target.value as Preset
        setPreset(next)
        if (next!=='custom') patch({margins:marginPresets[next].values})
      }}>
        {Object.entries(marginPresets).map(([key,{label}])=><option key={key} value={key}>{translateLabel(label)}</option>)}
        <option value="custom">{tr("Individuell …")}</option>
      </select>
    </label>
    {preset==='custom' && <div className="print-insets">
      {(Object.keys(labels) as (keyof Margins)[]).map(side=><label key={side}>{translateLabel(labels[side])} (mm)
        <input type="number" min="0" max="500" step=".5" value={margins[side]}
          onChange={e=>patch({margins:{...margins,[side]:Math.min(500,Math.max(0,Number(e.target.value)))}})}/>
      </label>)}
    </div>}
    {multiple && margins.left!==margins.right && <label className="print-check">
      <input type="checkbox" checked={!!mirror} onChange={e=>patch({mirror:e.target.checked})}/>
      {tr("Auf geraden Seiten spiegeln")}
    </label>}
    <details className="print-extra"><summary>{tr("Hilfslinien und Schnittmarken")}</summary>
      {guide && <label className="print-check"><input type="checkbox" checked={showMargin} onChange={e=>setShowMargin(e.target.checked)}/>{tr("Ränder in der Vorschau zeigen")}</label>}
      <label className="print-check"><input type="checkbox" checked={marks} onChange={e=>patch({marks:e.target.checked})}/>{tr("Schnittmarken drucken")}</label>
      {marks && Object.values(margins).some(value=>value<5) && <small>{tr("Für Schnittmarken werden mindestens 5 mm Rand reserviert.")}</small>}
    </details>
  </>
}
