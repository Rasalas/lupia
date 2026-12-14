import { useEffect, useRef, useState } from 'react'
import { savePreferences, usePreferences, tr, translateLabel, language, type LanguageChoice, type Theme } from '../locale'
import { Eye, Files, Save, Info, Keyboard, SlidersHorizontal, Printer } from 'lucide-react'
import { marginPresets, papers } from '../model/print'
import { printDefaults, readPrintDefaults } from '../model/printDefaults'
import { Shortcuts, commandIds, type Bindings } from './Shortcuts'
import { PreviewSettings } from './PreviewSettings'
import { DefaultApps } from './DefaultApps'
import { readUpdates, saveUpdates } from '../updater'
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
  { id: 'general', name: 'Allgemein', icon: SlidersHorizontal },
  ...(isDesktop ? [{id:'types', name:'Dateitypen', icon:Files} as const,
    {id:'preview', name:'Schnellansicht', icon:Eye} as const] : []),
  { id: 'shortcuts', name: 'Tastenkürzel', icon: Keyboard },
  { id: 'print', name: 'Drucken', icon: Printer },
  { id: 'info', name: 'Info', icon: Info },
] as const
export type SettingsTab = typeof tabs[number]['id']

interface Props {
  initialTab: SettingsTab
  bindings: Bindings
  onBindings: (value: Bindings) => void
  onForgetPasswords?: () => void
  recovery: boolean
  onRecovery: (enabled: boolean) => void
  onClose: () => void
}

export function SettingsDialog({initialTab, bindings, onBindings, recovery, onRecovery, onForgetPasswords, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState(initialTab)
  const preferences = usePreferences()
  const [choice,setChoice] = useState<LanguageChoice>(preferences.language)
  const [theme,setTheme] = useState<Theme>(preferences.theme)
  const title = tr("Einstellungen")
  const active = tabs.find(item=>item.id===tab)!
  const [forgotten,setForgotten] = useState(false)
  const [remember, setRemember] = useState(recovery)
  const [initialUpdates]=useState(readUpdates)
  const [updates,setUpdates]=useState(initialUpdates)
  const updatesChanged=JSON.stringify(initialUpdates)!==JSON.stringify(updates)
  const [initialPrint]=useState(readPrintDefaults)
  const [printing,setPrinting]=useState(initialPrint)
  const printChanged=JSON.stringify(initialPrint)!==JSON.stringify(printing)
  const [keys, setKeys] = useState(bindings)
  const [error, setError] = useState(false)
  const keysChanged = commandIds.some(id=>keys[id] !== bindings[id])
  const changed = updatesChanged || choice!==preferences.language || theme!==preferences.theme || printChanged || keysChanged || remember !== recovery
  useEffect(() => {
    dialog.current!.showModal()
    dialog.current!.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus()
  }, [])

  const save = () => {
    try {
      if (choice!==preferences.language || theme!==preferences.theme) savePreferences(choice, theme)
      if (updatesChanged) saveUpdates(updates)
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
        <span className="settings-section" aria-hidden="true">{translateLabel(active.name)}</span>
        <button className="tool" aria-label={tr("Schließen")} onClick={()=>dialog.current!.close()}><Icon name="close" width={16}/></button>
      </header>
      <div role="tablist" aria-orientation="vertical" aria-label={title}>
        {tabs.map(({id,name,icon: Symbol},i)=><button key={id} role="tab" id={'tab-'+id} aria-controls={'panel-'+id}
          title={translateLabel(name)} aria-label={translateLabel(name)} tabIndex={tab===id ? 0 : -1} aria-selected={tab===id} onClick={()=>setTab(id)}
          onKeyDown={e=>{
            const next = e.key==='ArrowDown' || e.key==='ArrowRight' ? i+1 :
              e.key==='ArrowUp' || e.key==='ArrowLeft' ? i-1 :
              e.key==='Home' ? 0 : e.key==='End' ? tabs.length-1 : undefined
            if (next===undefined) return
            e.preventDefault()
            const index = (next+tabs.length)%tabs.length
            setTab(tabs[index].id)
            e.currentTarget.parentElement!.querySelectorAll('button')[index].focus()
          }}><Symbol size={16} aria-hidden="true"/><span>{translateLabel(name)}</span></button>)}
      </div>
      <section role="tabpanel" id="panel-general" aria-labelledby="tab-general" hidden={tab!=='general'}>
        <div className="settings-version">
          <img src="./icon.svg" alt="" width="44" height="44"/>
          <div><strong>Lupia</strong><span>Version {version}</span></div>
          <Updates />
        </div>
        {isDesktop && <>
          <h3>{tr("Updates")}</h3>
          <label className="recovery-setting"><input type="checkbox" checked={updates.automatic}
            onChange={e=>setUpdates({...updates,automatic:e.target.checked})}/>{tr("Automatisch nach Updates suchen")}</label>
          <label className="recovery-setting"><input type="checkbox" checked={updates.download}
            onChange={e=>setUpdates({...updates,download:e.target.checked})}/>{tr("Updates im Hintergrund herunterladen")}</label>
          <label className="recovery-setting"><input type="checkbox" checked={updates.beta}
            onChange={e=>setUpdates({...updates,beta:e.target.checked})}/>{tr("Beta-Versionen erhalten")}</label>
          <p>{tr("Lupia prüft höchstens einmal täglich automatisch auf GitHub. Du entscheidest, wann das Update installiert wird.")}</p>
        </>}
        <label className="settings-language">{tr('Sprache')}
          <select value={choice} onChange={e=>setChoice(e.target.value as LanguageChoice)}>
            <option value="system">{tr('System')}</option>
            <option value="de" lang="de">Deutsch</option>
            <option value="en" lang="en">English</option>
          </select>
        </label>
        <fieldset className="theme-choice">
          <legend>{tr('Erscheinungsbild')}</legend>
          {(['system','light','dark'] as const).map(mode=><label key={mode}>
            <input type="radio" name="theme" value={mode} checked={theme===mode} onChange={()=>setTheme(mode)}/>
            <span className={'theme-sample '+mode} aria-hidden="true"/>
            {tr(({system:'System', light:'Hell', dark:'Dunkel'} as const)[mode])}
          </label>)}
        </fieldset>
        <h3>{tr("Verlauf und Wiederherstellung")}</h3>
        <label className="recovery-setting">
          <input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} />
          {tr("Verlauf, Entwürfe, Lesepositionen und Notizen speichern")}
        </label>
        <p>{tr("Der Verlauf enthält lokale Datei- und Ordnerpfade. Für die Wiederherstellung speichert Lupia Originale und erkannten Text unverschlüsselt, auch beim Schwärzen oder beim Export mit Passwort.")}</p>
        <p>{tr("Wenn du die Option deaktivierst und sicherst, löscht Lupia den Verlauf, die Entwürfe, Lesepositionen und lokale Notizen. Das offene Dokument und Unterschriften bleiben erhalten.")}</p>
        {onForgetPasswords && (forgotten
          ? <p role="status">{tr("PDF-Passwörter vergessen. Bereits geöffnete Dokumente bleiben entsperrt.")}</p>
          : <button className="button" onClick={()=>{onForgetPasswords();setForgotten(true)}}>{tr("Gemerkte PDF-Passwörter vergessen")}</button>)}
      </section>
      {isDesktop && <section role="tabpanel" id="panel-types" aria-labelledby="tab-types" hidden={tab!=='types'}>
        {tab==='types' && <DefaultApps/>}
      </section>}
      {isDesktop && <section role="tabpanel" id="panel-preview" aria-labelledby="tab-preview" hidden={tab!=='preview'}>
        {tab==='preview' && <PreviewSettings/>}
      </section>}
      <section role="tabpanel" id="panel-shortcuts" aria-labelledby="tab-shortcuts" hidden={tab!=='shortcuts'}>
        <Shortcuts values={keys} onChange={setKeys}/>
      </section>
      <section role="tabpanel" id="panel-print" aria-labelledby="tab-print" hidden={tab!=='print'}>
        <h3>{tr("Druckvorgaben")}</h3>
        <p>{tr("Diese Werte gelten beim Öffnen der Druckvorschau. Dort kannst du sie für den aktuellen Auftrag ändern.")}</p>
        <div className="print-controls">
          <label className="print-row"><span>{tr("Papier")}</span>
            <select value={printing.paper} onChange={e=>setPrinting({...printing,paper:e.target.value as typeof printing.paper})}>
              {Object.entries(papers).map(([name,size])=><option key={name} value={name}>{translateLabel(name)} · {size.map(n=>n.toLocaleString(language())).join(' × ')} mm</option>)}
            </select>
          </label>
          <label className="print-row"><span>{tr("Ausrichtung")}</span>
            <select value={printing.orientation} onChange={e=>setPrinting({...printing,orientation:e.target.value as typeof printing.orientation})}>
              <option value="auto">{tr("Automatisch")}</option><option value="portrait">{tr("Hochformat")}</option><option value="landscape">{tr("Querformat")}</option>
            </select>
          </label>
          {(['documents','photos'] as const).map(key=><label key={key} className="print-row">
            <span>{key==='documents'?tr("Rand für Dokumente"):tr("Rand für Bilder")}</span>
            <select value={printing[key]} onChange={e=>setPrinting({...printing,[key]:e.target.value})}>
              {Object.entries(marginPresets).map(([name,{label}])=><option key={name} value={name}>{translateLabel(label)}</option>)}
            </select>
          </label>)}
          <label className="print-check"><input type="checkbox" checked={printing.guides}
            onChange={e=>setPrinting({...printing,guides:e.target.checked})}/>{tr("Ränder in der Vorschau zeigen")}</label>
          {isDesktop && navigator.platform.startsWith('Mac') && <label className="print-check">
            <input type="checkbox" checked={printing.system} onChange={e=>setPrinting({...printing,system:e.target.checked})}/>
            {tr("macOS-Systemdialog vorauswählen")}
          </label>}
          <button className="button is-quiet" onClick={()=>setPrinting(printDefaults)}>{tr("Druckvorgaben zurücksetzen")}</button>
        </div>
      </section>
      <section role="tabpanel" id="panel-info" aria-labelledby="tab-info" className="about" hidden={tab!=='info'}>
        <h3>{tr("Datenschutz")}</h3>
        <p>{tr("Dateien, Texterkennung und gespeicherte Unterschriften bleiben auf diesem Gerät. Lupia benötigt kein Konto und verwendet kein Tracking.")}</p>
        <p>{isDesktop ? tr("Die Updatesuche und der Download verbinden sich mit GitHub. Die Automatik lässt sich unter „Allgemein“ ausschalten.") : tr("Die manuelle Updatesuche verbindet sich mit GitHub.")}</p>
        {isDesktop && <p>{tr("Beim Aktualisieren werden die EU und die nationalen Listenanbieter kontaktiert. Die PDF bleibt auf diesem Gerät.")}</p>}
        {isDesktop && <p>{tr("Die optionale Sperrprüfung kontaktiert den im Zertifikat angegebenen Dienst. Bei OCSP erhält er die Seriennummer und Prüfwerte des Ausstellers.")}</p>}
        {deployment.host && <p>{tr("Beim Laden der Web-App erhält")} {deployment.host} {tr("deine IP-Adresse.")}</p>}
        <ProjectLinks/>
      </section>
      {changed && <footer>
        {error ? <span role="alert">{tr("Einstellungen konnten nicht gespeichert werden.")}</span> :
          recovery && !remember && <span role="status">{tr("Sichern löscht auch lokale Notizen und die Entwürfe.")}</span>}
        <button className="button" onClick={()=>dialog.current!.close()}>{tr("Abbrechen")}</button>
        <button className="button is-primary" onClick={save}><Save size={15}/>{tr("Sichern")}</button>
      </footer>}
    </dialog>
  )
}

function ProjectLinks() {
  return (
    <>
      {deployment.privacyUrl || deployment.imprintUrl ? (
        <p className="about-legal">
          {deployment.privacyUrl ? <a href={deployment.privacyUrl} target="_blank" rel="noreferrer" onClick={external}>{tr("Datenschutzerklärung")}</a> : null}
          {deployment.imprintUrl ? <a href={deployment.imprintUrl} target="_blank" rel="noreferrer" onClick={external}>{tr("Impressum")}</a> : null}
        </p>
      ) : null}

      <h3>{tr("Projekt")}</h3>
      <div className="about-links">
        <a href={links.source} target="_blank" rel="noreferrer" onClick={external}>
          <BrandIcon name="github" mono />
          <strong>{tr("Quellcode auf GitHub")}</strong>
          <span>{tr("Open Source unter MIT-Lizenz")}</span>
        </a>
        <a href={links.issues} target="_blank" rel="noreferrer" onClick={external}>
          <Icon name="info" width={20} />
          <strong>{tr("Fehler melden")}</strong>
          <span>{tr("Ideen und Probleme als Issue")}</span>
        </a>
      </div>

      {deployment.funding ? (
        <>
          <h3>{tr("Unterstützen")}</h3>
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
