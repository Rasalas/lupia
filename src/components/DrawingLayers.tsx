import { useRef, useState } from 'react'
import { Check, Layers, X } from 'lucide-react'
import { tr } from '../locale'
import type { Source } from '../model/types'
import type { Drawing } from '../pdf/cad'

export function DrawingLayers({
  drawing,
  name,
  apply,
}: {
  drawing: Drawing
  name: string
  apply: (source: Source) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [hidden, setHidden] = useState(drawing.hidden)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function save() {
    setBusy(true)
    setFailed(false)
    try {
      const { renderDrawing } = await import('../pdf/image-import')
      const next = await renderDrawing(name, { ...drawing, hidden })
      if (dialog.current?.open) {
        dialog.current.close()
        apply(next)
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className="button drawing-layers"
        onClick={() => {
          setHidden(drawing.hidden)
          setFailed(false)
          dialog.current?.showModal()
        }}
      >
        <Layers size={15} />
        {drawing.layout && <span>{drawing.layout} · </span>}
        {tr('Ebenen')} · {drawing.layers.length - drawing.hidden.length}/{drawing.layers.length}
      </button>
      <dialog ref={dialog} className="dialog drawing-dialog" aria-labelledby="drawing-heading">
        <header>
          <h2 id="drawing-heading">
            {drawing.layout || tr('Modell')} · {tr('Ebenen')}
          </h2>
          <button className="tool" aria-label={tr('Schließen')} onClick={() => dialog.current?.close()}>
            <X size={16} />
          </button>
        </header>
        {drawing.incomplete && (
          <p>{tr('Einige Zeichnungselemente oder Layouts konnten nicht dargestellt werden.')}</p>
        )}
        <section>
          {drawing.layers.map((label, i) => (
            <label key={i}>
              <input
                type="checkbox"
                disabled={busy}
                checked={!hidden.includes(i)}
                onChange={(e) => setHidden(e.target.checked ? hidden.filter((n) => n !== i) : [...hidden, i])}
              />
              {label}
            </label>
          ))}
        </section>
        {failed && <p role="alert">{tr('Das Bild „{0}“ konnte nicht geöffnet werden.', name)}</p>}
        <footer>
          <button className="button" onClick={() => dialog.current?.close()}>
            {tr('Abbrechen')}
          </button>
          <button
            className="button is-primary"
            onClick={save}
            disabled={
              busy ||
              hidden.length === drawing.layers.length ||
              (hidden.length === drawing.hidden.length && drawing.hidden.every((i) => hidden.includes(i)))
            }
          >
            <Check size={16} />
            {tr('Übernehmen')}
          </button>
        </footer>
      </dialog>
    </>
  )
}
