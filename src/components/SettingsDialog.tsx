import { useEffect, useRef, useState } from 'react'
import { chooseLanguage, useLanguage, type Language } from '../locale'
import { Save, Info, Keyboard, SlidersHorizontal, Printer } from 'lucide-react'
import { marginPresets, papers } from '../model/print'
import { printDefaults, readPrintDefaults } from '../model/printDefaults'
import { Shortcuts, commandIds, type Bindings } from './Shortcuts'
import { Updates } from './Updates'
import { deployment, links, version } from '../config'
import { isDesktop, openExternal } from '../desktop'
import { BrandIcon, Icon } from './icons'

// Desktop webviews do not open new windows; hand links to the system browser instead.
const external = (e: React.MouseEvent<HTMLAnchorElement>) => {
  if (!isDesktop) return
  e.preventDefault()
  void openExternal(e.currentTarget.href)
}


const tabs = [
  { id: 'general', name: 'Allgemein', english: 'General', icon: SlidersHorizontal },
  { id: 'shortcuts', name: 'Tastenkürzel', english: 'Shortcuts', icon: Keyboard },
  { id: 'print', name: 'Drucken', english: 'Printing', icon: Printer },
  { id: 'info', name: 'Info', english: 'Info', icon: Info },
] as const
export type SettingsTab = typeof tabs[number]['id']

interface Props {
  initialTab: SettingsTab
  bindings: Bindings
  onBindings: (value: Bindings) => void
  recovery: boolean
  onRecovery: (enabled: boolean) => void
  onClose: () => void
}

export function SettingsDialog({initialTab, bindings, onBindings, recovery, onRecovery, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState(initialTab)
  const language=useLanguage()
  const [choice,setChoice]=useState(language)
  const en=language==='en'
  const title = en ? 'Settings' : 'Einstellungen'
  const active = tabs.find(item=>item.id===tab)!
  const [remember, setRemember] = useState(recovery)
  const [initialPrint]=useState(readPrintDefaults)
  const [printing,setPrinting]=useState(initialPrint)
  const printChanged=JSON.stringify(initialPrint)!==JSON.stringify(printing)
  const [keys, setKeys] = useState(bindings)
  const [error, setError] = useState(false)
  const keysChanged = commandIds.some(id=>keys[id] !== bindings[id])
  const changed = choice!==language || printChanged || keysChanged || remember !== recovery
  useEffect(() => {
    dialog.current!.showModal()
    dialog.current!.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus()
  }, [])

  const save = () => {
    try {
      if (choice!==language) chooseLanguage(choice)
      if (printChanged) localStorage.setItem('printDefaults',JSON.stringify(printing))
      if (keysChanged) {
        localStorage.setItem('shortcuts', JSON.stringify(keys))
        onBindings(keys)
      }
      if (remember !== recovery) onRecovery(remember)
      dialog.current!.close()
    } catch { setError(true) }
  }
  return (
    <dialog ref={dialog} className="dialog settings" onClose={onClose} aria-labelledby="settings-title">
      <header>
        <h2 id="settings-title">{title}</h2>
        <span className="settings-section" aria-hidden="true">{en?active.english:active.name}</span>
        <button className="tool" aria-label={en?'Close':'Schließen'} onClick={()=>dialog.current!.close()}><Icon name="close" width={16}/></button>
      </header>
      <div role="tablist" aria-orientation="vertical" aria-label={title}>
        {tabs.map(({id,name,english,icon: Symbol},i)=><button key={id} role="tab" id={'tab-'+id} aria-controls={'panel-'+id}
          title={en?english:name} aria-label={en?english:name} tabIndex={tab===id ? 0 : -1} aria-selected={tab===id} onClick={()=>setTab(id)}
          onKeyDown={e=>{
            const next = e.key==='ArrowDown' || e.key==='ArrowRight' ? i+1 :
              e.key==='ArrowUp' || e.key==='ArrowLeft' ? i-1 :
              e.key==='Home' ? 0 : e.key==='End' ? tabs.length-1 : undefined
            if (next===undefined) return
            e.preventDefault()
            const index = (next+tabs.length)%tabs.length
            setTab(tabs[index].id)
            e.currentTarget.parentElement!.querySelectorAll('button')[index].focus()
          }}><Symbol size={16} aria-hidden="true"/><span>{en?english:name}</span></button>)}
      </div>
      <section role="tabpanel" id="panel-general" aria-labelledby="tab-general" hidden={tab!=='general'}>
        <div className="settings-version">
          <img src="./icon.svg" alt="" width="44" height="44"/>
          <div><strong>PDF Preview</strong><span>Version {version}</span></div>
          <Updates />
        </div>
        <label className="settings-language">{en?'Language · home and settings':'Sprache · Start und Einstellungen'}
          <select value={choice} onChange={e=>setChoice(e.target.value as Language)}>
            <option value="de">Deutsch</option><option value="en">English (Beta)</option>
          </select>
        </label>
        <h3>{en?'History and recovery':'Verlauf und Wiederherstellung'}</h3>
        <label className="recovery-setting">
          <input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} />
          {en?'Remember recent items, drafts, reading positions and notes':'Verlauf, Entwürfe, Lesepositionen und Notizen speichern'}
        </label>
        {en ? <p>File paths, source documents and recognized text are saved locally without encryption, including before redaction. Turning this off clears history, drafts, reading positions and notes. Open files and signatures are kept.</p> : <><p>Der Verlauf enthält lokale Datei- und Ordnerpfade. Für die Wiederherstellung speichert PDF Preview Originale und erkannten Text unverschlüsselt, auch beim Schwärzen oder beim Export mit Passwort.</p>
        <p>Wenn du die Option deaktivierst und sicherst, löscht PDF Preview den Verlauf, die Entwürfe, Lesepositionen und lokale Notizen. Das offene Dokument und Unterschriften bleiben erhalten.</p></>}
      </section>
      <section role="tabpanel" id="panel-shortcuts" aria-labelledby="tab-shortcuts" hidden={tab!=='shortcuts'}>
        <Shortcuts values={keys} onChange={setKeys}/>
      </section>
      <section role="tabpanel" id="panel-print" aria-labelledby="tab-print" hidden={tab!=='print'}>
        <h3>Druckvorgaben</h3>
        <p>Diese Werte gelten beim Öffnen der Druckvorschau. Dort kannst du sie für den aktuellen Auftrag ändern.</p>
        <div className="print-controls">
          <label className="print-row"><span>Papier</span>
            <select value={printing.paper} onChange={e=>setPrinting({...printing,paper:e.target.value as typeof printing.paper})}>
              {Object.entries(papers).map(([name,size])=><option key={name} value={name}>{name} · {size.map(n=>n.toLocaleString('de-DE')).join(' × ')} mm</option>)}
            </select>
          </label>
          <label className="print-row"><span>Ausrichtung</span>
            <select value={printing.orientation} onChange={e=>setPrinting({...printing,orientation:e.target.value as typeof printing.orientation})}>
              <option value="auto">Automatisch</option><option value="portrait">Hochformat</option><option value="landscape">Querformat</option>
            </select>
          </label>
          {(['documents','photos'] as const).map(key=><label key={key} className="print-row">
            <span>{key==='documents'?'Rand für Dokumente':'Rand für Bilder'}</span>
            <select value={printing[key]} onChange={e=>setPrinting({...printing,[key]:e.target.value})}>
              {Object.entries(marginPresets).map(([name,{label}])=><option key={name} value={name}>{label}</option>)}
            </select>
          </label>)}
          <label className="print-check"><input type="checkbox" checked={printing.guides}
            onChange={e=>setPrinting({...printing,guides:e.target.checked})}/>Ränder in der Vorschau zeigen</label>
          {isDesktop && navigator.platform.startsWith('Mac') && <label className="print-check">
            <input type="checkbox" checked={printing.system} onChange={e=>setPrinting({...printing,system:e.target.checked})}/>
            macOS-Systemdialog vorauswählen
          </label>}
          <button className="button is-quiet" onClick={()=>setPrinting(printDefaults)}>Druckvorgaben zurücksetzen</button>
        </div>
      </section>
      <section role="tabpanel" id="panel-info" aria-labelledby="tab-info" className="about" hidden={tab!=='info'}>
        <h3>Datenschutz</h3>
        <p>Dateien, Texterkennung und gespeicherte Unterschriften bleiben auf diesem Gerät. PDF Preview benötigt kein Konto und verwendet kein Tracking.</p>
        <p>Die manuelle Updatesuche verbindet sich mit GitHub.</p>
        {deployment.host && <p>Beim Laden der Web-App erhält {deployment.host} deine IP-Adresse.</p>}
        <ProjectLinks/>
      </section>
      {changed && <footer>
        {error ? <span role="alert">Einstellungen konnten nicht gespeichert werden.</span> :
          recovery && !remember && <span role="status">Sichern löscht auch lokale Notizen und die Entwürfe.</span>}
        <button className="button" onClick={()=>dialog.current!.close()}>{en?'Cancel':'Abbrechen'}</button>
        <button className="button is-primary" onClick={save}><Save size={15}/>{en?'Save':'Sichern'}</button>
      </footer>}
    </dialog>
  )
}

function ProjectLinks() {
  return (
    <>
      {deployment.privacyUrl || deployment.imprintUrl ? (
        <p className="about-legal">
          {deployment.privacyUrl ? <a href={deployment.privacyUrl} target="_blank" rel="noreferrer" onClick={external}>Datenschutzerklärung</a> : null}
          {deployment.imprintUrl ? <a href={deployment.imprintUrl} target="_blank" rel="noreferrer" onClick={external}>Impressum</a> : null}
        </p>
      ) : null}

      <h3>Projekt</h3>
      <div className="about-links">
        <a href={links.source} target="_blank" rel="noreferrer" onClick={external}>
          <BrandIcon name="github" mono />
          <strong>Quellcode auf GitHub</strong>
          <span>Open Source unter MIT-Lizenz</span>
        </a>
        <a href={links.issues} target="_blank" rel="noreferrer" onClick={external}>
          <Icon name="info" width={20} />
          <strong>Fehler melden</strong>
          <span>Ideen und Probleme als Issue</span>
        </a>
      </div>

      {deployment.funding ? (
        <>
          <h3>Unterstützen</h3>
          <div className="about-links">
            <a href={links.coffee} target="_blank" rel="noreferrer" onClick={external}>
              <BrandIcon name="coffee" />
              <strong>Buy Me a Coffee</strong>
            </a>
            <a href={links.sponsors} target="_blank" rel="noreferrer" onClick={external}>
              <BrandIcon name="sponsors" />
              <strong>GitHub Sponsors</strong>
            </a>
          </div>
        </>
      ) : null}
    </>
  )
}
