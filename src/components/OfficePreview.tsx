import {useEffect,useMemo,useState} from 'react'
import {inspectDocument,type DocumentView} from '../model/office'
import TextReader from './TextReader'
import TablePreview from './TablePreview'

export default function OfficePreview({file,remember}:{file:File;remember:boolean}) {
  const [data,setData]=useState<DocumentView>()
  const [index,setIndex]=useState(0)
  const [error,setError]=useState('')
  useEffect(()=>{
    let live=true
    void inspectDocument(file).then(result=>{if(live)setData(result)}).catch(e=>{
      if(live)setError(e.message?.includes('zu groß')?e.message:'Keine lesbare Vorschau. Die Datei ist leer, beschädigt oder verschlüsselt.')
    })
    return ()=>{live=false}
  },[file])
  const sheet=data?.kind==='sheets'?data.sheets[index]:undefined
  const tsv=useMemo(()=>sheet && new File([sheet.text],sheet.name+'.tsv'),[sheet])
  if (!data) return <p className="preview-message" role="status">{error||'Wird geöffnet …'}</p>
  if (data.kind==='archive') return <div className="reading-area"><section className="text-preview" tabIndex={0}><article>
    <h1>{file.name}</h1><p>{data.entries.length} Dateien</p>
    {data.entries.map(({name,size},i)=><p key={i} className="zip-entry"><bdi>{name}</bdi><small>{size.toLocaleString()} B</small></p>)}
  </article></section></div>
  if (data.kind==='document') return <TextReader text={data.text} markdown={false} clipped={false} remember={remember}/>
  return <div className="book-preview">
    <div className="table-tools"><select aria-label="Tabellenblatt" value={index} onChange={e=>setIndex(Number(e.target.value))}>
      {data.sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}
    </select><small>Gespeicherte Werte</small></div>
    {sheet && tsv && <TablePreview key={index} remember={remember} text={sheet.text} file={tsv}/>}
  </div>
}
