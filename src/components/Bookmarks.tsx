import { tr } from '../locale'
import { useState } from 'react'
import type { Page } from '../model/types'
import { Icon } from './icons'

interface Props {
  pages: Page[]
  current: string | null
  onJump: (id: string) => void
  onChange: (pageId: string, titles: string[]) => void
}

export function Bookmarks({ pages, current, onJump, onChange }: Props) {
  const [title, setTitle] = useState('')
  const index = pages.findIndex((p) => p.id === current)
  const page = pages[index]
  return (
    <section className="bookmarks" aria-label={tr("Lesezeichen")}>
      <form onSubmit={(e) => {
        e.preventDefault()
        if (!page || !title.trim()) return
        onChange(page.id, [...(page.bookmarks ?? []), title.trim()])
        setTitle('')
      }}>
        <input aria-label={tr("Name des Lesezeichens")} placeholder={tr("Seite {0} merken", index + 1)} value={title} onChange={(e) => setTitle(e.target.value)} />
        <button className="tool" aria-label={tr("Lesezeichen hinzufügen")} disabled={!title.trim() || !page}><Icon name="plus" /></button>
      </form>
      <div className="bookmark-list">
        {pages.map((p, i) => p.bookmarks?.map((name, j) => (
          <div className="bookmark-item" key={p.id + ':' + j}>
            <button aria-current={p.id === current ? 'page' : undefined} onClick={() => onJump(p.id)}>
              <span>{name}</span><small>{i + 1}</small>
            </button>
            <button className="tool" aria-label={tr("Lesezeichen „{0}“ entfernen", name)} onClick={() => onChange(p.id, p.bookmarks!.filter((_, k) => k !== j))}>
              <Icon name="close" width={13} />
            </button>
          </div>
        )))}
        {pages.some((p) => p.bookmarks?.length) ? null : <p>{tr("Gib oben einen Namen ein, um die aktuelle Seite wiederzufinden.")}</p>}
      </div>
    </section>
  )
}
