import { tr, language, useLanguage } from '../locale'
import {useEffect,useMemo,useState} from 'react'
import {inspectDocument,type DocumentView} from '../model/office'
import TextReader from './TextReader'
import TablePreview from './TablePreview'

export default function OfficePreview({file,remember}:{file:File;remember:boolean}) {
  const uiLanguage = useLanguage()
  const [query,setQuery]=useState('')
  const [data,setData]=useState<DocumentView>()
  const [index,setIndex]=useState(0)
  const [error,setError]=useState('')
  useEffect(()=>{
    let live=true
    setError('')
    setData(undefined)
    setIndex(0)
    const controller=new AbortController()
    void inspectDocument(file,controller.signal).then(result=>{if(live)setData(result)}).catch(e=>{
      if(live)setError(e.message?.includes(tr("zu groß"))?e.message:tr("Keine lesbare Vorschau. Die Datei ist leer, beschädigt oder verschlüsselt."))
    })
    return ()=>{live=false;controller.abort()}
  },[file,uiLanguage])
  const sheet=data?.kind==='sheets'?data.sheets[index]:undefined
  const tsv=useMemo(()=>sheet && new File([sheet.text],sheet.name+'.tsv'),[sheet])
  if (!data) return <p className="preview-message" role="status">{error||tr("Wird geöffnet …")}</p>
  if (data.kind==='cover') return <Cover jpeg={data.jpeg}/>
  if (data.kind==='archive') return <div className="reading-area"><section className="text-preview" tabIndex={0}><article>
    <h1>{file.name}</h1><p>{data.entries.length === 1 ? tr("1 Datei") : tr("{0} Dateien", data.entries.length)}</p>
    {data.entries.length>1&&<input type="search" className="archive-filter" value={query} onChange={e=>setQuery(e.target.value)}
      placeholder={tr("Dateien filtern")} aria-label={tr("Dateien filtern")}/>}
    {data.entries.filter(e=>e.name.toLowerCase().includes(query.toLowerCase())).map(({name,size},i)=><p key={i} className="zip-entry"><bdi>{name}</bdi><small>{size.toLocaleString(language(), {style:'unit',unit:'byte',notation:'compact'})}</small></p>)}
    {data.excerpt&&<pre>{data.excerpt}</pre>}
  </article></section></div>
  if (data.kind==='document') return <TextReader text={data.text} markdown={false} clipped={false} remember={remember}/>
  return <div className="book-preview">
    <div className="table-tools"><select aria-label={tr("Tabellenblatt")} value={index} onChange={e=>setIndex(Number(e.target.value))}>
      {data.sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}
    </select><small>{tr("Gespeicherte Werte")}</small></div>
    {sheet && tsv && <TablePreview key={index} remember={remember} text={sheet.text} file={tsv}/>}
  </div>
}

function Cover({ jpeg }: { jpeg: Uint8Array }) {
  const [url,setUrl]=useState('')
  useEffect(()=>{
    const src=URL.createObjectURL(new Blob([jpeg as BlobPart],{type:'image/jpeg'}))
    setUrl(src)
    return ()=>URL.revokeObjectURL(src)
  },[jpeg])
  return <figure className="office-cover">
    <figcaption>{tr("Nur das eingebettete Vorschaubild ist verfügbar.")}</figcaption>
    {url && <img src={url} alt=""/>}
  </figure>
}
