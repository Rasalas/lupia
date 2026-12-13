import { translateLabel, tr } from '../locale'
import { useEffect, useRef, useState } from 'react'
import { shortcutLabel, type Bindings } from './Shortcuts'
import { nibPaths, type MarkupStyle, type Signature, type Tool } from './AnnotationLayer'
import { Icon, type IconName } from './icons'

export const COLORS = ['#e5383b', '#f28c28', '#f5c400', '#2fa84f', '#2b7de9', '#8a4fd8', '#1d1d1b']
export const HIGHLIGHT_COLORS = ['#ffd400', '#7ee36a', '#7cc7ff', '#ff8fc7', '#c9a8ff']
const WIDTHS = [1, 2, 4]
const SIZES = [10, 12, 14, 18, 24, 36]

const captions: Partial<Record<Tool, string>> = { highlight: "Hervorheben", ink: "Zeichnen", redact: "Schwärzen", text: 'Text' }

const SHAPES: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'rect', icon: 'square', label: "Rechteck" },
  { tool: 'ellipse', icon: 'circle', label: 'Oval' },
  { tool: 'line', icon: 'line', label: "Linie" },
  { tool: 'arrow', icon: 'arrow', label: "Pfeil" },
]

const TOOLS: { tool: Tool; icon: IconName; label: string }[] = [
  { tool: 'select', icon: 'cursor', label: "Auswählen (Text und Markierungen)" },
  { tool: 'highlight', icon: 'marker', label: "Text hervorheben" },
  { tool: 'ink', icon: 'pen', label: "Zeichnen" },
  { tool: 'nib', icon: 'nib', label: "Füller (dünn bei schnellen Strichen, mit Stift nach Druck)" },
  { tool: 'redact', icon: 'redact', label: "Bereich schwärzen" },
  { tool: 'text', icon: 'text', label: 'Text' },
]

interface Props {
  onPhoto?: () => void
  bindings: Bindings
  tool: Tool
  style: MarkupStyle
  highlightColor: string
  /** Kind of the selected annotation, so the bar shows the settings that apply to it. */
  selectedKind: 'highlight' | 'text' | 'shape' | 'redact' | null
  signatures: Signature[]
  signature: Signature | null
  onTool: (tool: Tool) => void
  onStyle: (patch: Partial<MarkupStyle>) => void
  onHighlightColor: (color: string) => void
  onSignature: (s: Signature) => void
  onNewSignature: () => void
  onImportSignatures: () => void
  onExportSignatures: () => void
  onDeleteSignature: (id: string) => void
  /** Touch layout: two rows at the bottom of the screen with a done button. */
  compact?: boolean
  onDone?: () => void
}

export function MarkupBar(p: Props) {
  const [signatureMenu, setSignatureMenu] = useState(false)
  const picker = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!signatureMenu) return
    const outside = (e: PointerEvent) => { if (!picker.current?.contains(e.target as Node)) setSignatureMenu(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setSignatureMenu(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [signatureMenu])
  const shape = SHAPES.find((s) => s.tool === p.tool)
  const showStyle = p.selectedKind || (p.tool !== 'select' && p.tool !== 'signature')
  const highlightMode = p.selectedKind === 'highlight' || (p.selectedKind === null && p.tool === 'highlight')
  const textMode = p.selectedKind === 'text' || (p.selectedKind === null && p.tool === 'text')

  return (
    <div className={`markup-bar${p.compact ? ' is-compact' : ''}`} role="toolbar" aria-label={tr("Markierungswerkzeuge")}>
      <div className="toolbar-group markup-tools">
        {p.onPhoto && <button className="tool" aria-label={tr("Bild anpassen")} title={tr("Zuschneiden, begradigen und Farben anpassen")} onClick={p.onPhoto}>
          <Icon name="crop"/><span>{tr("Bild anpassen")}</span>
        </button>}
        {TOOLS.map((t) => (
          <button key={t.tool} className="tool" title={translateLabel(t.label) + ' ' + shortcutLabel(p.bindings[t.tool])} aria-label={translateLabel(t.label)} aria-pressed={p.tool === t.tool}
            onMouseDown={(e) => { if (t.tool === 'highlight' || t.tool === 'redact') e.preventDefault() }}
            onClick={() => p.onTool(t.tool)}>
            <Icon name={t.icon} />
            {captions[t.tool] && <span>{translateLabel(captions[t.tool] ?? "")}</span>}
          </button>
        ))}
        <label className="tool shape-picker" data-active={!!shape} title={tr("Beim Ziehen ⇧ halten für Quadrate, Kreise und Winkel in 45°-Schritten")}>
          <Icon name={shape?.icon ?? 'square'} /><span>{shape ? translateLabel(shape.label) : tr("Formen")}</span><Icon name="down" width={12} />
          <select aria-label={tr("Formen")} value={shape?.tool ?? ''} onChange={(e) => {
            p.onTool(e.target.value as Tool)
            e.target.blur()
          }}>
            <option disabled value="">{tr("Formen")}</option>
            {SHAPES.map((s) => <option value={s.tool} key={s.tool}>{translateLabel(s.label)}</option>)}
          </select>
        </label>
        <div className="signature-picker" ref={picker}>
          <button
            className="tool"
            title={tr("Unterschrift")}
            aria-label={tr("Unterschrift")}
            aria-pressed={p.tool === 'signature'}
            aria-haspopup="menu"
            aria-expanded={signatureMenu}
            onClick={() => setSignatureMenu((o) => !o)}
          >
            <Icon name="signature" /><span>{tr("Unterschreiben")}</span>
          </button>
          {signatureMenu ? (
            <div className="signature-menu" role="menu">
              {p.signatures.map((s) => (
                <div key={s.id} className="signature-item">
                  <button
                    role="menuitem"
                    aria-label={tr("Diese Unterschrift platzieren")}
                    onClick={() => {
                      p.onSignature(s)
                      setSignatureMenu(false)
                    }}
                  >
                    <svg viewBox={`-4 -4 ${s.w + 8} ${s.h + 8}`} height="44">
                      {s.image ? (
                        <image href={s.image} width={s.w} height={s.h} />
                      ) : (
                        <path d={nibPaths(s.paths, Math.max(s.w, s.h) / 100, s.pressures)} fill={s.color ?? 'currentColor'} />
                      )}
                    </svg>
                  </button>
                  <button className="signature-delete" aria-label={tr("Unterschrift löschen")} onClick={() => p.onDeleteSignature(s.id)}>
                    <Icon name="close" width={12} height={12} />
                  </button>
                </div>
              ))}
              <button
                className="signature-new"
                role="menuitem"
                onClick={() => {
                  setSignatureMenu(false)
                  p.onNewSignature()
                }}
              >
                {tr("Neue Unterschrift …")}
              </button>
              <div className="signature-transfer">
                <button
                  role="menuitem"
                  title={tr("Unterschriften-Datei (JSON) oder Bild einer Unterschrift (PNG, JPEG)")}
                  onClick={() => {
                    setSignatureMenu(false)
                    p.onImportSignatures()
                  }}
                >
                  <Icon name="import" width={14} />
                  {tr("Importieren …")}
                </button>
                <button
                  role="menuitem"
                  disabled={!p.signatures.length}
                  title={tr("Als Datei sichern, etwa für einen anderen Browser oder ein anderes Gerät")}
                  onClick={() => {
                    setSignatureMenu(false)
                    p.onExportSignatures()
                  }}
                >
                  <Icon name="export" width={14} />
                  {tr("Exportieren …")}
                </button>
              </div>
              <p className="signature-note">{tr("Unterschriften werden nur in diesem Browser gespeichert. Mit „Exportieren“ nimmst du sie in einen anderen mit.")}</p>
            </div>
          ) : null}
        </div>
      </div>

      {p.compact || !showStyle ? null : <div className="markup-sep" />}

      <div className="markup-style">
      {!showStyle ? null : p.tool === 'redact' || p.selectedKind === 'redact' ? (
        <strong className="redact-hint">{p.tool === 'redact' ? tr("Bereich zum Schwärzen aufziehen") : tr("Schwärzung ausgewählt")}</strong>
      ) : <>
        <div className="swatches" role="radiogroup" aria-label={tr("Farbe")}>
          {(highlightMode ? HIGHLIGHT_COLORS : COLORS).map((c) => {
            const active = highlightMode ? p.highlightColor === c : p.style.color === c
            return (
              <button
                key={c}
                className={`swatch${active ? ' is-active' : ''}`}
                style={{ background: c }}
                role="radio"
                aria-checked={active}
                aria-label={tr("Farbe {0}", c)}
                onClick={() => (highlightMode ? p.onHighlightColor(c) : p.onStyle({ color: c }))}
              />
            )
          })}
        </div>

        {highlightMode ? null : (
          <>
            <div className="markup-sep" />
            {textMode ? (
              <label className="size-select">
                <span>{tr("Größe")}</span>
                <select value={p.style.size} onChange={(e) => p.onStyle({ size: Number(e.target.value) })}>
                  {SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s} pt
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="widths" role="radiogroup" aria-label={tr("Linienstärke")}>
                {WIDTHS.map((w) => (
                  <button
                    key={w}
                    className={`width${p.style.width === w ? ' is-active' : ''}`}
                    role="radio"
                    aria-checked={p.style.width === w}
                    aria-label={tr("Linienstärke {0} pt", w)}
                    onClick={() => p.onStyle({ width: w })}
                  >
                    <span style={{ height: w + 1 }} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </>}
      {p.compact ? (
        <button className="button is-primary markup-done" onClick={p.onDone}>
          <Icon name="check" width={15} />
          {tr("Fertig")}
        </button>
      ) : (
        <span className="markup-hint">{hint(p.tool, p.signature)}</span>
      )}
      </div>
    </div>
  )
}

function hint(tool: Tool, signature: Signature | null): string {
  switch (tool) {
    case 'redact':
      return tr("Mit Esc zur Auswahl wechseln und Bereiche bearbeiten")
    case 'select':
      return ''
    case 'highlight':
      return tr("Text auswählen, um ihn hervorzuheben")
    case 'ink':
      return tr("Auf der Seite zeichnen")
    case 'nib':
      return tr("Schreiben wie mit Füller: langsam dick, schnell dünn")
    case 'text':
      return tr("Auf die Seite klicken und schreiben")
    case 'signature':
      return signature ? tr("Auf die Seite klicken, um die Unterschrift zu platzieren") : ''
    default:
      return tr("Auf der Seite ziehen")
  }
}
