import { useState, useEffect } from 'react'
import { tr } from '../locale'
import { readSwatches, type Swatch } from '../model/swatches'
import { CopyValue } from './ValueActions'

export default function SwatchPreview({ file }: { file:File }) {
  const [colors,setColors] = useState<Swatch[]>()
  useEffect(()=>{
    let live = true
    void readSwatches(file).catch(()=>[]).then(list=>{if (live) setColors(list)})
    return ()=>{live=false}
  },[file])
  if (!colors?.length) return <p className="preview-message" role="status">{colors ? tr("Datei konnte nicht gelesen werden.") : tr("Wird geöffnet …")}</p>
  return <section className="swatch-grid">
    {colors.map(({name,hex,model},i)=><div key={i}>
      <div className="swatch-color" style={{backgroundColor:hex}}/>
      <div className="swatch-info">
        <span><strong title={name}>{name || model}</strong><code>{hex}</code></span>
        <CopyValue value={hex} label={tr("Farbwert kopieren")}/>
      </div>
    </div>)}
  </section>
}
