import { useEffect, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { tr } from '../locale'

// Watch only the visible file. Avoid opening a second copy or walking the
// directory. A replacement can keep the same size, so include its identity.
export function watchFile(path:string, interval:number, changed:()=>void) {
  let stopped=false, timer=0, checking=false
  let previous:string|undefined
  const check=async()=>{
    if (stopped || checking || document.hidden) return
    checking=true
    clearTimeout(timer)
    try {
      const {stat}=await import('@tauri-apps/plugin-fs')
      const info=await stat(path)
      const stamp=JSON.stringify([info.size,info.mtime,info.ino])
      if (!stopped && previous!==undefined && previous!==stamp) changed()
      previous=stamp
    } catch { /* An atomic save can temporarily remove the file. Try again. */ }
    finally {
      checking=false
      if (!stopped) timer=window.setTimeout(check,interval)
    }
  }
  void check()
  document.addEventListener('visibilitychange',check)
  return ()=>{
    stopped=true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange',check)
  }
}

export function FileChanges({path,dirty,reload}:{path:string;dirty:boolean;reload:()=>void}) {
  const [pending,setPending]=useState(false)
  useEffect(()=>{
    setPending(false)
    return watchFile(path,3000,()=>setPending(true))
  },[path])
  return pending && <div className="file-changes" role="status">
    <span>{dirty ? tr("Datei extern geändert. Sichere deine Änderungen als Kopie.") : tr("Datei wurde geändert.")}</span>
    {!dirty && <button className="button" onClick={reload}><RefreshCw size={14}/>{tr("Neu laden")}</button>}
    <button className="tool" aria-label={tr("Schließen")} onClick={()=>setPending(false)}><X size={15}/></button>
  </div>
}
