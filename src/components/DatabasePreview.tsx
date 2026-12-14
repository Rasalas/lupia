import { useEffect, useState } from 'react'
import { tr } from '../locale'
import { decode } from '../model/decoder'
import type { SqlTable } from '../model/schema'
import SchemaPreview from './SchemaPreview'
import SqlData from './SqlData'
import BinaryPreview from './BinaryPreview'

export default function DatabasePreview({ file }: { file: File }) {
  const [data, setData] = useState<{ tables: SqlTable[]; clipped: boolean } | null>()
  const [index, setIndex] = useState(-1)
  useEffect(() => {
    const controller = new AbortController()
    void decode<NonNullable<typeof data>>(
      new Worker(new URL('../model/database.worker.ts', import.meta.url), { type: 'module' }),
      file,
      controller.signal,
    )
      .then((result) => {
        setData(result)
        setIndex(result.tables.length === 1 ? 0 : -1)
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(null)
      })
    return () => controller.abort()
  }, [file])
  if (data === null) return <BinaryPreview file={file} />
  if (!data) return <p className="preview-message">{tr('Tabellen und Beziehungen werden gelesen …')}</p>
  const { tables, clipped } = data
  if (!tables.length) return <p className="preview-message">{tr('Keine Tabellen vorhanden.')}</p>
  const select = (name: string) => setIndex(tables.findIndex((t) => t.name === name))
  return (
    <section className="source-preview">
      <div className="source-tabs">
        <button aria-pressed={index < 0} onClick={() => setIndex(-1)}>
          {tr('Beziehungen')}
        </button>
        <div className="table-tabs">
          {tables.map((table, i) => (
            <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
              {table.name}
            </button>
          ))}
        </div>
      </div>
      {clipped && <p role="status">{tr('Gekürzte Vorschau · bis zu 100 Tabellen und 500 Zeilen pro Tabelle')}</p>}
      {index < 0 ? (
        <SchemaPreview tables={tables} select={select} />
      ) : (
        <SqlData key={index} table={tables[index]} tables={tables} select={select} reveal={false} />
      )}
    </section>
  )
}
