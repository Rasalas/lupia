import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, FilePlus2, File, Folder, X } from 'lucide-react'
import type { Session } from '../persist'
import { TOUCH, useMedia } from '../useMedia'
import { Icon } from './icons'

import { recentItems, forgetRecent, type RecentItem } from '../desktop'

function RecentHistory({open}:{open:(item:RecentItem)=>void}) {
  const [items,setItems] = useState<RecentItem[]>([])
  const [error,setError] = useState(false)
  useEffect(()=>{void recentItems().then(setItems).catch(()=>{})},[])
  const remove = (path?:string) => {
    setError(false)
    void forgetRecent(path).then(setItems).catch(()=>setError(true))
  }
  if (!items.length) return null
  return <section className="recent-history" aria-label="Zuletzt geöffnet">
    <header><h2>Zuletzt geöffnet</h2><button className="button is-quiet" onClick={()=>remove()}>Verlauf leeren</button></header>
    {error && <p role="alert">Der Verlauf konnte nicht geändert werden.</p>}
    <div>{[true,false].map(directory=>{
      const group = items.filter(item=>item[1]===directory)
      const Symbol = directory ? Folder : File
      return !!group.length && <section key={String(directory)}>
        <h3>{directory ? 'Ordner' : 'Dateien'}</h3>
        {group.map(item=>{
          const [path] = item
          const parts = path.split(/[\\/]/)
          const name = parts.pop() || path
          return <div key={path}>
            <button title={path} onClick={()=>open(item)}><Symbol size={18}/><span>{name}<small>{parts.at(-1)}</small></span></button>
            <button title="Aus dem Verlauf entfernen" aria-label={name+' aus dem Verlauf entfernen'} onClick={()=>remove(path)}><X size={14}/></button>
          </div>
        })}
      </section>
    })}</div>
  </section>
}

interface Props {
  onRecent?: (item:RecentItem)=>void
  session: Session | null
  onOptions?: (anchor: DOMRect) => void
  onBlank: () => void
  onOpen: () => void
  onRestore: () => void
  onDiscard: () => void
  onUndo?: () => void
  onRedo?: () => void
  status: ReactNode
  onAbout: () => void
  shortcut: string
}

export function EmptyState({ onRecent, session, onOptions, onBlank, onOpen, onRestore, onDiscard, onUndo, onRedo, status, onAbout, shortcut }: Props) {
  const touch = useMedia(TOUCH)
  return (
    <div className="empty">
      <div className="start-content">
        <section className="open-area">
          <img className="app-mark" src="./icon.svg" width="112" height="112" alt="" />
          <h1>Vorschau</h1>
          <p>{touch ? 'Öffne eine Datei oder durchsuche einen Ordner.' : 'Öffne eine Datei oder einen Ordner zum Durchblättern.'}</p>
          <div className="open-actions">
            <div className="open-picker">
              <button className="button is-primary" onClick={onOpen}>
                <Icon name="open" width={18} />
                Öffnen …
                {touch ? null : <kbd>{shortcut}</kbd>}
              </button>
              {onOptions && (
                <button className="button is-primary open-options" aria-label="Öffnungsoptionen" aria-haspopup="menu"
                  title="Datei oder Ordner öffnen" onClick={(e) => onOptions(e.currentTarget.parentElement!.getBoundingClientRect())}>
                  <ChevronDown size={16} />
                </button>
              )}
            </div>
            <button className="button" onClick={onBlank}><FilePlus2 size={18} />Leeres Dokument</button>
          </div>
          <small>{touch ? 'PDF · Bilder · Video · Audio · EPUB · Text' : <>Text oder Bilder hier ablegen oder mit {shortcut.replace('O', 'V')} einfügen</>}</small>
          {status}
          {(onUndo || onRedo) && (
            <div className="start-history">
              {onUndo && <button className="button is-quiet" onClick={onUndo}><Icon name="undo" width={15} />Schließen widerrufen</button>}
              {onRedo && <button className="button is-quiet" onClick={onRedo}><Icon name="redo" width={15} />Wiederholen</button>}
            </div>
          )}
        </section>
        {session ? (
          <div className="restore">
            <Icon name="restore" width={22} />
            <div>
              <strong title={session.title}>{session.title || 'Unbenannt'}</strong>
              <span>
                {session.pages.length} {session.pages.length === 1 ? 'Seite' : 'Seiten'} · zuletzt bearbeitet{' '}
                {new Date(session.savedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}
              </span>
            </div>
            <button className="button is-primary" onClick={onRestore}>Wiederherstellen</button>
            <button className="button is-quiet" onClick={onDiscard}>Verwerfen</button>
          </div>
        ) : null}
        {onRecent && <RecentHistory open={onRecent}/>}
      </div>
      <footer>
        <button onClick={onAbout} title="Über Vorschau und Datenschutz" aria-haspopup="dialog">
          <Icon name="info" width={16} />Deine Dateien bleiben auf diesem Gerät.
        </button>
      </footer>
    </div>
  )
}
