import initSqlJs from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import type { SqlTable } from './schema'

const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"'
self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    if (file.size > 128 * 1024 * 1024 || (await file.slice(0, 16).text()) !== 'SQLite format 3\0') throw Error()
    const sql = await initSqlJs({ locateFile: () => wasm })
    const db = new sql.Database(new Uint8Array(await file.arrayBuffer()))
    try {
      db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY;')
      // Only ordinary tables in the in-memory snapshot, never views or virtual tables.
      const names =
        db.exec(
          "SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 101",
        )[0]?.values ?? []
      const tables: SqlTable[] = []
      let budget = 2_000_000,
        remaining = 5000,
        clipped = names.length > 100
      for (const [raw] of names.slice(0, 100)) {
        const name = String(raw)
        const columns = db.exec('SELECT name,type,pk,"notnull" FROM pragma_table_info(?)', [name])[0]?.values ?? []
        if (!columns.length || columns.length > remaining) {
          clipped = true
          continue
        }
        remaining -= columns.length
        const refs = db.exec('SELECT "from","table","to" FROM pragma_foreign_key_list(?)', [name])[0]?.values ?? []
        const table: SqlTable = {
          name,
          rows: [],
          columns: columns.map(([field, type, pk, required]) => {
            const ref = refs.find((r) => r[0] === field)
            return {
              name: String(field),
              type: String(type),
              primary: !!pk,
              required: !!required,
              reference: ref ? { table: String(ref[1]), column: ref[2] ? String(ref[2]) : undefined } : undefined,
            }
          }),
        }
        // Bound both the result set and individual fields before crossing the WASM boundary.
        const fields = table.columns.map((c) => {
          const id = quote(c.name)
          return `CASE WHEN typeof(${id})='blob' THEN '['||length(${id})||' B]' ELSE substr(CAST(${id} AS TEXT),1,2049) END`
        })
        const query = db.prepare('SELECT ' + fields.join(',') + ' FROM main.' + quote(name) + ' LIMIT 501')
        try {
          while (query.step()) {
            if (budget <= 0 || table.rows.length === 500) {
              clipped = true
              break
            }
            table.rows.push(
              query.get().map((value) => {
                if (value === null) return null
                const s = String(value)
                budget -= s.length + 4
                if (s.length > 2048) {
                  clipped = true
                  return s.slice(0, 2048) + '…'
                }
                return s
              }),
            )
          }
        } finally {
          query.free()
        }
        tables.push(table)
      }
      self.postMessage({ tables, clipped })
    } finally {
      db.close()
    }
  } catch {
    self.postMessage(null)
  }
}
