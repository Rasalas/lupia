export interface Column {
  name: string
  type: string
  primary: boolean
  required: boolean
  reference?: { table: string; column?: string }
}

export interface SqlTable {
  name: string
  columns: Column[]
  rows: (string | null | undefined)[][]
}

// A structural preview only. Never connect to a DB or evaluate statements or expressions.
// Tokenize comments, quoted identifiers and strings before splitting on commas or semicolons.
const tokens = /--[^\r\n]*|#[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|\$\$[\s\S]*?(?:\$\$|$)|'(?:''|\\[\s\S]|[^'\\])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|[\p{L}\p{N}_$]+|[^\s]/gu
const unquote = (s: string) => ['"', '`', '['].includes(s[0]) ? s.slice(1, -1).replace(/""|``/g, (pair) => pair[0]) : s
const key = (s: string) => s.toLowerCase()

function qualified(parts: string[], start: number) {
  let end = start + 1
  while (parts[end] === '.' && parts[end + 1]) end += 2
  return { name: parts.slice(start, end).map(unquote).join(''), end }
}

function fields(parts: string[], open: number) {
  const values: string[][] = []
  let depth = 1
  let start = open + 1
  for (let i = start; i < parts.length; i++) {
    if (parts[i] === '(') depth++
    if (parts[i] === ')') depth--
    if (!depth || (parts[i] === ',' && depth === 1)) {
      if (i > start) values.push(parts.slice(start, i))
      if (!depth) return values
      start = i + 1
    }
  }
  return []
}

function constraints(table: SqlTable, parts: string[], column?: Column) {
  const words = parts.map((p) => p.toUpperCase())
  const primary = words.indexOf('PRIMARY')
  const foreign = words.indexOf('FOREIGN')
  const ref = words.indexOf('REFERENCES')
  const opening = Math.max(primary, foreign) + 2
  const local = column ? [column] : parts[opening] === '(' ? fields(parts, opening).map(([name]) =>
    table.columns.find((c) => key(c.name) === key(unquote(name)))) : []
  const target = qualified(parts, ref + 1)
  const remote = ref >= 0 && parts[target.end] === '(' ? fields(parts, target.end) : []
  local.forEach((c, i) => {
    if (!c) return
    if (primary >= 0) c.primary = true
    if (ref >= 0) c.reference = { table: target.name, column: remote[i] && unquote(remote[i][0]) }
  })
}

function createTable(parts: string[]): SqlTable | undefined {
  let i = 1
  if (/^(TEMP|TEMPORARY|UNLOGGED)$/i.test(parts[i])) i++
  if (!/^TABLE$/i.test(parts[i])) return
  i += /^IF$/i.test(parts[i + 1]) ? 4 : 1
  const { name, end } = qualified(parts, i)
  if (!name || parts[end] !== '(') return
  const table: SqlTable = { name, columns: [], rows: [] }
  const keys: string[][] = []
  for (const field of fields(parts, end)) {
    if (/^(CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|KEY|INDEX|FULLTEXT|EXCLUDE)$/i.test(field[0])) {
      keys.push(field)
      continue
    }
    const typeEnd = field.findIndex((p, index) => index > 0 && /^(NOT|NULL|DEFAULT|PRIMARY|UNIQUE|CHECK|REFERENCES|COLLATE|CONSTRAINT|AUTO_INCREMENT|GENERATED|COMMENT|IDENTITY)$/i.test(p))
    const type = field.slice(1, typeEnd < 0 ? undefined : typeEnd).join(' ').replace(/\s+([(),])/g, '$1').replace(/\( /g, '(')
    const column = { name: unquote(field[0]), type, primary: false, required: /\bNOT NULL\b/i.test(field.join(' ')) }
    constraints(table, field, column)
    table.columns.push(column)
  }
  for (const definition of keys) constraints(table, definition)
  if (table.columns.length) return table
}

// Show a few literal VALUES rows in the declared column order. Unknown expressions
// invalidate the row, missing columns stay unset, and SQL NULL stays distinct from ''.
function sampleRows(parts: string[], tables: Map<string, SqlTable>) {
  const { name, end } = qualified(parts, 2)
  const table = tables.get(key(name))
  if (!table || table.rows.length >= 1000 || table.columns.length > 100) return
  const indices = parts[end] === '('
    ? fields(parts, end).map(([field]) => table.columns.findIndex((column) => key(column.name) === key(unquote(field))))
    : table.columns.map((_, i) => i)
  const values = parts.findIndex((part) => /^VALUES$/i.test(part))
  if (values < 0 || !indices.length || indices.includes(-1)) return
  for (let i = values + 1; parts[i] === '(' && table.rows.length < 1000;) {
    const cells = fields(parts, i)
    if (!cells.length || cells.length !== indices.length) break
    const row: (string | null | undefined)[] = table.columns.map(() => undefined)
    const valid = cells.every((cell, index) => {
      const value = cell.join('')
      const column = indices[index]
      if (cell.length === 1 && value.startsWith("'") && value.length >= 2) row[column] = value.slice(1, -1).replace(/''/g, "'")
      else if (/^null$/i.test(value)) row[column] = null
      else if (/^(?:true|false|[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)$/i.test(value)) row[column] = value
      else return false
      return true
    })
    if (valid) table.rows.push(row)
    i += cells.reduce((n, cell) => n + cell.length + 1, 1)
    if (parts[i++] !== ',') break
  }
}

export function sqlSchema(text: string) {
  const tables = new Map<string, SqlTable>()
  const alters: string[][] = []
  let statement: string[] = []
  for (const [token] of (text + '\n;').matchAll(tokens)) {
    if (/^(--|#|\/\*)/.test(token)) continue
    if (token !== ';') {
      if (statement.length < 50000) statement.push(token)
      continue
    }
    if (/^CREATE$/i.test(statement[0])) {
      const table = createTable(statement)
      if (table) tables.set(key(table.name), table)
    } else if (/^(INSERT|REPLACE)$/i.test(statement[0])) {
      const into = /^IGNORE$/i.test(statement[1]) ? 2 : 1
      if (/^INTO$/i.test(statement[into])) sampleRows(into===1?statement:statement.slice(1),tables)
    }
    else if (/^ALTER$/i.test(statement[0]) && /^TABLE$/i.test(statement[1])) alters.push(statement)
    statement = []
  }
  for (const alter of alters) {
    const { name, end } = qualified(alter, /^ONLY$/i.test(alter[2]) ? 3 : 2)
    const table = tables.get(key(name))
    if (table) {
      // MySQL dumps group several ADD CONSTRAINT clauses in one statement.
      for (const clause of fields(['(', ...alter.slice(end), ')'], 0)) constraints(table, clause)
    }
  }
  return [...tables.values()]
}
