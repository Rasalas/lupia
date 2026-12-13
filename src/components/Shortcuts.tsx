import { tr, translateLabel } from '../locale'
import { useState } from 'react'

export const commands = {
  palette: ['Befehl suchen','Mod+Shift+P'],
  select: ['Auswählen','V'], highlight: ['Hervorheben','H'], note: ['Notiz zur Auswahl','N'],
  notes: ['Markierungen und Notizen','Shift+N'], ink: ['Zeichnen','D'], nib: ['Füller','F'],
  redact: ['Schwärzen','S'], text: ['Text einfügen','T'], rect: ['Rechteck','R'], ellipse: ['Oval','O'],
  line: ['Linie','L'], arrow: ['Pfeil','P'], signature: ['Unterschrift','U'], certificate: ['Digitale Signaturen','Shift+U'],
  area: ['Bereich kopieren','Mod+Shift+C'], crop: ['Beschneiden','Mod+K'], ocr: ['Text erkennen','Shift+T'],
  markup: ['Bearbeiten','Mod+Shift+A'], sidebar: ['Seitenleiste','Mod+Alt+S'],
  left: ['Nach links drehen','Mod+L'], right: ['Nach rechts drehen','Mod+R'],
  duplicate: ['Seiten duplizieren','Mod+D'], blank: ['Leere Seite einfügen','Mod+Shift+B'],
  split: ['Einzel-PDFs','Shift+E'], protect: ['PDF schützen','Shift+P'],
  present: ['Von Anfang an präsentieren','F5'], presentHere: ['Ab aktueller Seite präsentieren','Shift+F5'],
  fit: ['An Breite anpassen','1'], page: ['Ganze Seite','2'], actual: ['Originalgröße','Mod+0'],
  close: ['Dokument schließen','Mod+Shift+X'], settings: ['Einstellungen','Mod+,'],
} as const
export type Command = keyof typeof commands
export type Bindings = Record<Command, string>
export const commandIds = Object.keys(commands) as Command[]
export const defaults = Object.fromEntries(commandIds.map((id) => [id,commands[id][1]])) as Bindings
const fixed = ['Mod+A','Mod+C','Mod+O','Mod+P','Mod+S','Mod+Shift+S','Mod+F','Mod+G','Mod+Shift+G','Mod+Z','Mod+Shift+Z','Mod+Y','Mod+V','Mod+X','Mod+W','Mod+Q','Mod++','Mod+=','Mod+-']
export function readBindings(): Bindings {
  try {
    const saved = JSON.parse(localStorage.getItem('shortcuts') ?? '{}')
    return Object.fromEntries(commandIds.map((id) => [id, typeof saved[id] === 'string' ? saved[id] : defaults[id]])) as Bindings
  } catch { return defaults }
}
export function chord(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'code'>) {
  const key = e.altKey && e.code.startsWith('Key') ? e.code.slice(3) : e.key.toUpperCase()
  if (!/^(?:[A-Z0-9,]|F(?:[1-9]|1[0-2]))$/.test(key)) return ''
  return [e.ctrlKey || e.metaKey ? 'Mod' : '',e.altKey ? 'Alt' : '',e.shiftKey ? 'Shift' : '',key].filter(Boolean).join('+')
}
export const shortcutLabel = (shortcut: string) => /Mac|iPhone|iPad/.test(navigator.platform)
  ? shortcut.replace('Mod+','⌘').replace('Shift+','⇧').replace('Alt+','⌥') : shortcut.replace('Mod+',tr("Strg+")).replace('Shift+',tr("Umschalt+"))

export function Shortcuts({ values, onChange }: { values: Bindings; onChange: (value: Bindings) => void }) {
  const [message,setMessage] = useState('')
  const [query,setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = commandIds.filter(id=>translateLabel(commands[id][0]).toLowerCase().includes(term))
  return <div className="shortcuts">
    <input type="search" aria-label={tr("Befehl suchen")} placeholder={tr("Befehl suchen")} value={query} onChange={e=>{setQuery(e.target.value); setMessage('')}} />
    <p role="status" className={message ? 'conflict' : ''}>{message || tr("Feld wählen und Kürzel drücken. Mit der Rücktaste entfernst du es.")}</p>
    <div>{!matches.length && <p>{tr("Kein passender Befehl.")}</p>}
    {matches.map((id) => <label key={id}>{translateLabel(commands[id][0])}
      <input aria-label={translateLabel(commands[id][0])} readOnly value={shortcutLabel(values[id])} placeholder={tr("Ohne")} onKeyDown={(e) => {
        if (e.key === 'Tab' || e.key === 'Escape') return
        e.preventDefault()
        if (['Control','Alt','Shift','Meta'].includes(e.key)) return
        const value = chord(e)
        if (!value && e.key !== 'Backspace' && e.key !== 'Delete') return setMessage(tr("Wähle einen Buchstaben, eine Zahl oder eine Funktionstaste."))
        if (fixed.includes(value)) return setMessage(tr("Diese Kombination ist reserviert."))
        const used = value && commandIds.find((other) => other !== id && values[other] === value)
        if (used) return setMessage(tr("Bereits belegt für „") + translateLabel(commands[used][0]) + tr("“."))
        setMessage('')
        onChange({ ...values, [id]: value })
      }} />
    </label>)}</div>
    <button className="button is-quiet" onClick={()=>{onChange(defaults); setMessage(''); setQuery('')}}>{tr("Alle Kürzel zurücksetzen")}</button>
  </div>
}
