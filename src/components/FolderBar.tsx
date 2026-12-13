import { tr } from '../locale'
import type { ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { fileType, type Folder, type FolderEntry } from '../model/folder'

interface Props {
  folder: Folder
  files: FolderEntry[]
  edited: Set<FolderEntry>
  disabled: boolean
  children?: ReactNode
  pageLabel?: string
  onStep: (direction: -1 | 1) => void
  onFilter: (imagesOnly: boolean) => void
  onDraft: (entry: FolderEntry) => void
}

export function FolderBar({ folder, files, edited, disabled, children, pageLabel, onStep, onFilter, onDraft }: Props) {
  const index = files.indexOf(folder.current)
  const nextDraft = [...edited].find((entry) => entry !== folder.current)
  const canFilter = folder.entries.some((f) => fileType(f.name).startsWith('image/'))
  const label = folder.imagesOnly ? tr("Bilder") : folder.name
  return (
    <nav className="folder-bar" aria-label={tr("Ordner durchsuchen")}>
      <button className="tool" aria-label={tr("Vorherige Datei")} title={tr("Vorherige Datei (←)")} disabled={disabled || index <= 0} onClick={() => onStep(-1)}>
        <ChevronLeft size={18} />
      </button>
      <button className="tool" aria-label={tr("Nächste Datei")} title={tr("Nächste Datei (→)")} disabled={disabled || index === files.length - 1} onClick={() => onStep(1)}>
        <ChevronRight size={18} />
      </button>
      <div className="title">
        {children ?? <strong title={folder.current.name}>{folder.current.name}</strong>}
        <div className="title-meta">
          <label className="folder-filter" title={folder.name}>
            <span aria-live="polite" className="folder-count">{index + 1} {tr("von")} {files.length}</span>
            <span className="folder-name"> · {label}</span>
            {canFilter && <>
              <ChevronDown size={12} />
              <select aria-label={tr("Dateitypen im Ordner")} disabled={disabled} value={folder.imagesOnly ? 'images' : 'all'}
                onChange={(e) => { onFilter(e.target.value === 'images'); e.target.blur() }}>
                <option value="all">{tr("Alle Dateien")}</option>
                <option value="images">{tr("Bilder")}</option>
              </select>
            </>}
          </label>
          {pageLabel && <span className="folder-page"> · {pageLabel}</span>}
          {edited.size > 0 && <button className="folder-edits" disabled={disabled || !nextDraft}
            title={nextDraft ? tr("Zur bearbeiteten Datei wechseln") : tr("Bearbeitungen vor dem Schließen sichern")}
            onClick={() => nextDraft && onDraft(nextDraft)}>· {edited.size} {tr("bearbeitet")}</button>}
        </div>
      </div>
    </nav>
  )
}
