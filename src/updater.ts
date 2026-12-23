import { useSyncExternalStore } from 'react'
import { links, version } from './config'
import { isDesktop } from './desktop'
import { newestRelease, updateDue } from './model/updates'

const preferencesKey = 'updatePreferences'
const plannedKey = 'plannedUpdate'
const lastCheck = 'lastUpdateCheck'
export type UpdatePreferences = { automatic:boolean; download:boolean; beta:boolean }
export function readUpdates():UpdatePreferences {
  let prefs
  try { prefs = JSON.parse(localStorage.getItem(preferencesKey) || '{}') } catch { /* defaults */ }
  return {automatic:prefs?.automatic!==false,download:prefs?.download!==false,beta:prefs?.beta===true}
}

type Status = {
  busy?:'check'|'download'
  error?:'check'|'download'|'install'|'storage'
  checked?:boolean
  available?:string
  ready?:string
  planned?:string
  url?:string
  notice?:boolean
}
let state:Status = {}
const listeners = new Set<()=>void>()
function subscribe(fn:()=>void) { listeners.add(fn); return ()=>{listeners.delete(fn)} }
export const useUpdates = () => useSyncExternalStore(subscribe,()=>state)
function change(patch:Status) {
  state={...state,...patch}
  listeners.forEach(fn=>fn())
}
export const dismissUpdate = () => change({notice:false})

async function native(action:string,beta:boolean,expected?:string,tag?:string) {
  const {invoke}=await import('@tauri-apps/api/core')
  return invoke<string|null>('signed_update',{action,beta,tag:tag??null,version:expected??null})
}

async function releaseTag(beta:boolean) {
  const response=await fetch('https://api.github.com/repos/Rasalas/lupia/releases'+(beta?'?per_page=100':'/latest'),{
    credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)
  })
  if (!response.ok) throw Error()
  const data=await response.json()
  return newestRelease(version,Array.isArray(data)?data:[data],beta)
}

export async function checkUpdates(automatic=false) {
  if (state.busy || state.planned) return
  const prefs=readUpdates()
  if (automatic && (!isDesktop || !prefs.automatic || !updateDue(Number(localStorage.getItem(lastCheck)),Date.now()))) return
  change({busy:'check',error:undefined,checked:false,url:undefined})
  try {
    if (!isDesktop) {
      const tag=await releaseTag(false)
      change({available:tag,url:tag?links.source+'/releases/tag/'+tag:undefined,checked:true})
      return
    }
    localStorage.setItem(lastCheck,String(Date.now()))
    const tag=prefs.beta ? await releaseTag(true) : undefined
    const next=await native('check',prefs.beta,undefined,tag)
    if (prefs.beta!==readUpdates().beta) return
    const ready=next===state.ready ? state.ready : undefined
    change({available:next||undefined,ready,checked:true,notice:!!next && automatic})
    if (next && !ready && readUpdates().download && (!automatic || readUpdates().automatic)) {
      await downloadUpdate(next,prefs.beta)
    }
  } catch { change({error:'check'}) }
  finally { change({busy:undefined}) }
}

export async function downloadUpdate(expected:string,beta=readUpdates().beta) {
  change({busy:'download',error:undefined,notice:false})
  try {
    const ready=await native('download',beta,expected,'v'+expected)
    if (ready!==expected) throw Error()
    if (readUpdates().beta===beta) change({ready,notice:true})
  } catch { change({error:'download'}) }
  finally { change({busy:undefined}) }
}

/** Approve the downloaded version for installation on quit, or withdraw that. */
export async function planUpdate() {
  const planned=state.planned?undefined:state.ready
  try {
    await native('plan',readUpdates().beta,planned)
    if (planned) localStorage.setItem(plannedKey,planned)
    else localStorage.removeItem(plannedKey)
    change({planned,notice:false,error:undefined})
  } catch { change({error:'storage',ready:undefined,planned:undefined}) }
}

let restarting=false
/** Quit, install and start again. Unsaved changes still come first. */
export async function installUpdate() {
  const planned=state.ready
  if (!planned || restarting) return
  try {
    localStorage.setItem(plannedKey,planned)
    change({planned,notice:false,error:undefined})
    restarting=true
    await native('restart',readUpdates().beta,planned)
  } catch {
    restarting=false
    localStorage.removeItem(plannedKey)
    change({error:'storage',ready:undefined,planned:undefined})
  }
}

/** The user stayed because of unsaved changes, so offer the update again. */
export function exitCancelled() {
  if (!restarting) return
  restarting=false
  localStorage.removeItem(plannedKey)
  void native('plan',readUpdates().beta).catch(()=>{})
  change({planned:undefined,notice:true})
}

export function saveUpdates(prefs:UpdatePreferences) {
  const previous=readUpdates()
  localStorage.setItem(preferencesKey,JSON.stringify(prefs))
  if (previous.beta!==prefs.beta) {
    localStorage.removeItem(lastCheck)
    localStorage.removeItem(plannedKey)
    if (state.planned) void native('plan',prefs.beta).catch(()=>{})
    state={}
    change({})
  }
  if (prefs.automatic && (!previous.automatic || previous.beta!==prefs.beta)) void checkUpdates(true)
  else if (prefs.download && !previous.download && state.available && !state.ready && !state.busy) void downloadUpdate(state.available)
}

// Runs once before the editor mounts. A plan that never came to pass, for example
// because Windows shut down, stays in place for the next time Lupia quits.
export async function startUpdates() {
  try {
    const planned=localStorage.getItem(plannedKey) || undefined
    localStorage.removeItem(plannedKey)
    const ready=await native('startup',readUpdates().beta,planned)
    if (ready) {
      if (ready===planned) localStorage.setItem(plannedKey,ready)
      change({available:ready,ready,planned:ready===planned?planned:undefined,notice:ready!==planned})
    } else if (planned && planned!==version) change({error:'install',notice:true})
  } catch { change({error:'install',notice:true}) }
  if (!state.error && !state.ready) setTimeout(()=>void checkUpdates(true),5000)
  setInterval(()=>void checkUpdates(true),60*60*1000)
}
