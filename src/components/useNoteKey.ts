import { useEffect, useState } from 'react'

export function useNoteKey(remember:boolean, kind:string, identity:string) {
  const [key,setKey] = useState('')
  useEffect(()=>{
    if (!remember) return
    let live = true
    void crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity)).then(hash=>{
      if (live) setKey('text-notes-'+kind+'-'+Array.from(new Uint8Array(hash)).join('.'))
    }).catch(()=>{ if (live) setKey('') })
    return ()=>{live=false}
  },[remember,kind,identity])
  return remember ? key : ''
}
