import { useEffect, useRef, useState } from 'react'
import { Check, PencilLine, Trash2, X } from 'lucide-react'
import type { Annotation, Page } from '../model/types'

type Highlight = Extract<Annotation, { type: 'highlight' }>
type Target = { pageId: string; id: string }
interface Props {
  pages: Page[]
  edit: Target | null
  setEdit: (target: Target | null) => void
  onJump: (target: Target) => void
  onSave: (pageId: string, mark: Highlight) => void
  onRemove: (target: Target) => void
  onClose: () => void
}

export function Highlights({ pages, edit, setEdit, onJump, onSave, onRemove, onClose }: Props) {
  const [query, setQuery] = useState('')
  const editor = useRef<HTMLTextAreaElement>(null)
  const items = pages.flatMap((page, i) => (page.annotations ?? [])
    .filter((a): a is Highlight => a.type === 'highlight')
    .map((mark) => ({ mark, number: i + 1, target: { pageId: page.id, id: mark.id } })))
  const shown = items.filter(({ mark }) => [mark.quote, mark.note].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    if (edit) setQuery('')
  }, [edit])
  useEffect(() => {
    if (edit) {
      editor.current?.focus()
      editor.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [edit, query])
  return <aside className="highlights-panel" aria-label="Markierungen">
    <header><strong>Markierungen · {items.length}</strong><button className="tool" aria-label="Markierungen schließen" onClick={onClose}><X size={17} /></button></header>
    <input type="search" placeholder="Zitate und Notizen durchsuchen" aria-label="Zitate und Notizen durchsuchen"
      value={query} onChange={(e) => setQuery(e.target.value)} />
    <div>
      {!shown.length && <p>{items.length ? 'Keine Treffer' : 'Wähle Text im Dokument aus und klicke auf „Notiz“ oder „Hervorheben“.'}</p>}
      {shown.map(({ mark, number, target }) => {
        const editing = edit?.pageId === target.pageId && edit.id === mark.id
        return <article key={target.pageId + mark.id}>
          <div>
            <button className="reference-link" onClick={() => onJump(target)}>Seite {number}</button>
            <button className="tool" aria-label="Notiz bearbeiten" onClick={() => setEdit(target)}><PencilLine size={15} /></button>
            <button className="tool" aria-label="Markierung entfernen" onClick={() => onRemove(target)}><Trash2 size={15} /></button>
          </div>
          <blockquote style={{ borderColor: mark.color }}>{mark.quote || 'Hervorhebung'}</blockquote>
          {editing ? <form onSubmit={(e) => {
            e.preventDefault()
            onSave(target.pageId, { ...mark, note: editor.current!.value.trim() })
            setEdit(null)
          }}>
            <textarea aria-label="Notiz" ref={editor} defaultValue={mark.note} placeholder="Notiz schreiben …"
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEdit(null)
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
              }} />
            <button className="button" type="button" onClick={() => setEdit(null)}>Abbrechen</button>
            <button className="button is-primary"><Check size={14} />Übernehmen</button>
          </form> : mark.note ? <p>{mark.note}</p> : <button className="reference-link" onClick={() => setEdit(target)}>Notiz hinzufügen</button>}
        </article>
      })}
    </div>
  </aside>
}
