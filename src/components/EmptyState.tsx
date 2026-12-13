import { useEffect, useState, type ReactNode } from 'react'
import {useLanguage} from '../locale'
import {links,version} from '../config'
import { Pin, ChevronDown, FilePlus2, File, Folder, X } from 'lucide-react'
import type { Session } from '../persist'
import { TOUCH, useMedia } from '../useMedia'
import { Icon } from './icons'

import { isDesktop, pinnedItems, recentItems, forgetRecent, type RecentItem } from '../desktop'

function RecentHistory({open}:{open:(item:RecentItem)=>void}) {
  const [pinned,setPinned]=useState<RecentItem[]>([])
  useEffect(()=>{void pinnedItems().then(setPinned).catch(()=>{})},[])
  const pin=(path:string)=>void pinnedItems(path).then(setPinned).catch(()=>setError(true))
  const isPinned=(path:string)=>pinned.some(item=>item[0]===path)
  const [items,setItems] = useState<RecentItem[]>([])
  const [error,setError] = useState(false)
  useEffect(()=>{void recentItems().then(setItems).catch(()=>{})},[])
  const remove = (path?:string) => {
    setError(false)
    void forgetRecent(path).then(items=>{setItems(items);setPinned(list=>list.filter(([p])=>path && p!==path))}).catch(()=>setError(true))
  }
  if (!items.length) return null
  return <section className="recent-history" aria-label="Zuletzt geöffnet">
    <header><h2>Zuletzt geöffnet</h2><button className="button is-quiet" onClick={()=>remove()}>Verlauf leeren</button></header>
    {error && <p role="alert">Der Verlauf konnte nicht geändert werden.</p>}
    <div>{[true,false].map(directory=>{
      const group = items.filter(item=>item[1]===directory).sort((a,b)=>Number(isPinned(b[0]))-Number(isPinned(a[0])))
      const Symbol = directory ? Folder : File
      return !!group.length && <section key={String(directory)}>
        <h3>{directory ? 'Ordner' : 'Dateien'}</h3>
        {group.map(item=>{
          const [path] = item
          const parts = path.split(/[\\/]/)
          const name = parts.pop() || path
          return <div key={path}>
            <button title={path} onClick={()=>open(item)}><Symbol size={18}/><span>{name}<small>{parts.at(-1)}</small></span></button>
            <button aria-pressed={isPinned(path)} title={isPinned(path)?'Loslösen':'Anheften'} aria-label={name+' anheften'} onClick={()=>pin(path)}><Pin size={14} fill={isPinned(path)?'currentColor':'none'}/></button>
            <button title="Aus dem Verlauf entfernen" aria-label={name+' aus dem Verlauf entfernen'} onClick={()=>remove(path)}><X size={14}/></button>
          </div>
        })}
      </section>
    })}</div>
  </section>
}

interface Props {
  onRecent?: (item:RecentItem)=>void
  sessions: Session[]
  onOptions?: (anchor: DOMRect) => void
  onBlank: () => void
  onOpen: () => void
  onRestore: (session:Session) => void
  onDiscard: (session:Session) => void
  onUndo?: () => void
  onRedo?: () => void
  status: ReactNode
  onSettings: () => void
  shortcut: string
}

export function EmptyState({ onRecent, sessions, onOptions, onBlank, onOpen, onRestore, onDiscard, onUndo, onRedo, status, onSettings, shortcut }: Props) {
  const language=useLanguage()
  const en=language==='en'
  const touch = useMedia(TOUCH)
  return (
    <div className="empty">
      <button className="tool start-settings" onClick={onSettings} aria-haspopup="dialog"
        title={en?'Settings':'Einstellungen'} aria-label={en?'Settings':'Einstellungen'}>
        <Icon name="settings" width={19} />
      </button>
      <div className="start-content">
        <section lang={language} className="open-area">
          <img className="app-mark" src="./icon.svg" width="112" height="112" alt="" />
          <h1>PDF Preview</h1>
          <p>{en ? 'Open a file or browse a folder.' : touch ? 'Öffne eine Datei oder durchsuche einen Ordner.' : 'Öffne eine Datei oder einen Ordner zum Durchblättern.'}</p>
          <div className="open-actions">
            <div className="open-picker">
              <button className="button is-primary" onClick={onOpen}>
                <Icon name="open" width={18} />
                {en?'Open …':'Öffnen …'}
                {touch ? null : <kbd>{shortcut}</kbd>}
              </button>
              {onOptions && (
                <button className="button is-primary open-options" aria-label={en?'Open options':'Öffnungsoptionen'} aria-haspopup="menu"
                  title="Datei oder Ordner öffnen" onClick={(e) => onOptions(e.currentTarget.parentElement!.getBoundingClientRect())}>
                  <ChevronDown size={16} />
                </button>
              )}
            </div>
            <button className="button" onClick={onBlank}><FilePlus2 size={18} />{en?'Blank document':'Leeres Dokument'}</button>
          </div>
          <small>{en ? 'Drop text or images here, or paste with '+shortcut.replace('O','V') : touch ? 'PDF · Bilder · Video · Audio · EPUB · Text' : <>Text oder Bilder hier ablegen oder mit {shortcut.replace('O', 'V')} einfügen</>}</small>
          {status}
          {(onUndo || onRedo) && (
            <div className="start-history">
              {onUndo && <button className="button is-quiet" onClick={onUndo}><Icon name="undo" width={15} />Schließen widerrufen</button>}
              {onRedo && <button className="button is-quiet" onClick={onRedo}><Icon name="redo" width={15} />Wiederholen</button>}
            </div>
          )}
        </section>
        {sessions.map(session=>(
          <div className="restore" key={session.pages[0].id}>
            <Icon name="restore" width={22} />
            <div>
              <strong title={session.title}>{session.title || 'Unbenannt'}</strong>
              <span>
                {session.pages.length} {session.pages.length === 1 ? 'Seite' : 'Seiten'} · zuletzt bearbeitet{' '}
                {new Date(session.savedAt).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}
              </span>
            </div>
            <button className="button is-primary" onClick={()=>onRestore(session)}><Icon name="restore" width={15}/>{en?'Restore':'Wiederherstellen'}</button>
            <button className="button is-quiet" onClick={()=>onDiscard(session)}>{en?'Discard':'Verwerfen'}</button>
          </div>
        ))}
        {onRecent && <RecentHistory open={onRecent}/>}
      </div>
      {!isDesktop && version.includes('-') &&
        <footer><a className="beta-link" href={links.source+'/releases/tag/v'+version} target="_blank" rel="noreferrer">Desktop · {version}</a></footer>}
    </div>
  )
}
