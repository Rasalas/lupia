import { useEffect, useState } from 'react'
import { File, Folder } from 'lucide-react'
import { tr } from '../locale'

type Summary = { count:number; limited:boolean; entries:[string,boolean][] }

export function FolderPreview({path,name}:{path:string;name:string}) {
  const [summary,setSummary] = useState<Summary|null>()
  useEffect(()=>{
    let live=true
    void import('@tauri-apps/api/core').then(({invoke})=>invoke<Summary>('finder_folder',{path}))
      .then(data=>{ if (live) setSummary(data) })
      .catch(()=>{ if (live) setSummary(null) })
    return ()=>{live=false}
  },[path])
  const label = summary === undefined ? tr("Wird geladen …")
    : summary === null ? tr("Ordner konnte nicht geöffnet werden.")
    : summary.limited ? tr("Erste 10.000 Einträge geprüft")
    : summary.count === 0 ? tr("Keine sichtbaren Einträge")
    : summary.count === 1 ? tr("1 sichtbarer Eintrag") : tr("{0} sichtbare Einträge",summary.count.toLocaleString())
  return <section className="folder-preview" aria-label={name}>
    <header>
      <Folder size={52} strokeWidth={1.3} aria-hidden="true"/>
      <div><h1 title={name}>{name}</h1><span role="status">{label}</span></div>
    </header>
    {!!summary?.entries.length && <ul>
      {summary.entries.map(([title,folder],index)=>{
        const Icon=folder?Folder:File
        return <li key={index}><Icon size={16} aria-label={folder ? tr("Unterordner") : tr("Datei")}/>
          <bdi title={title}>{title}</bdi></li>
      })}
    </ul>}
  </section>
}
