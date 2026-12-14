import { useEffect, useState } from 'react'
import { tr } from '../locale'
import BinaryPreview from './BinaryPreview'

export default function FontPreview({ file }: { file: File }) {
  const [face, setFace] = useState<FontFace | null>()
  const [size, setSize] = useState(52)
  const [text, setText] = useState(tr('Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich.'))
  useEffect(() => {
    let live = true,
      font: FontFace | undefined
    const load = async () => {
      if (file.size > 24 * 1024 * 1024) throw Error()
      const f = await new FontFace('preview-' + crypto.randomUUID(), await file.arrayBuffer()).load()
      if (live) {
        font = f
        document.fonts.add(f)
        setFace(f)
      }
    }
    void load().catch(() => {
      if (live) setFace(null)
    })
    return () => {
      live = false
      if (font) document.fonts.delete(font)
    }
  }, [file])
  if (face === null) return <BinaryPreview file={file} />
  if (!face) return <p className="preview-message">{tr('Wird geladen …')}</p>
  return (
    <section className="text-preview font-preview">
      <article>
        <div className="font-bar">
          <strong>{file.name}</strong>
          <input
            type="range"
            min="14"
            max="140"
            value={size}
            aria-label={tr('Schriftgröße')}
            onChange={(e) => setSize(+e.target.value)}
          />
          <output>{size} px</output>
        </div>
        <textarea
          maxLength={1024}
          rows={3}
          aria-label={tr('Beispieltext')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ fontFamily: face.family, fontSize: size }}
        />
        <div style={{ fontFamily: face.family }}>
          {[
            'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
            'abcdefghijklmnopqrstuvwxyz',
            'ÄÖÜ äöü ß 0123456789',
            '! ? € $ £ ¥ @ & % + − =',
          ].map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </article>
    </section>
  )
}
