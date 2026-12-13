import Papa from 'papaparse'
import { hidden, sensitive } from './privacy'

export function privateColumnsOf(rows:string[][]) {
  return new Set(rows.slice(0,2).flatMap(row=>row.flatMap((v,i)=>sensitive(v)?[i]:[])))
}

export function maskedTable(rows:string[][], head:number) {
  const columns=privateColumnsOf(rows)
  return rows.map((row,i)=>i<head?row:row.map((v,j)=>columns.has(j)&&v?hidden:v))
}

export function parseTable(text: string, tsv: boolean) {
  const declaration = /^sep=([,;\t|])(?:\r\n|\n|\r)/i.exec(text)
  const input = declaration ? text.slice(declaration[0].length) : text
  const tail = input.split(/\r?\n/, 3)
  const delimiter = [';', '\t', ',', '|'].find(d => !tail[0].includes(d) && tail[1]?.includes(d) && tail[1].split(d).length === tail[2]?.split(d).length)
  const { data } = Papa.parse<string[]>(input, {
    delimiter: tsv ? '\t' : declaration?.[1] ?? delimiter ?? '',
    delimitersToGuess: [';', '\t', ',', '|'],
    skipEmptyLines: true,
  })
  const columns = data.reduce((max, row) => Math.max(max, row.length), 0)
  return { data, columns }
}

export function cellType(value: string) {
  const s = value.trim()
  if (/^[+-]?(?:\d+(?:[.,]\d+)?|\d{1,3}(?:[.,]\d{3})+[.,]\d+)(?:\s*[%€$])?$/.test(s)) return 'number'
  if (/^(?:\d{4}-\d\d-\d\d|\d{1,2}\.\d{1,2}\.\d{4})/.test(s)) return 'date'
  if (/^(?:true|false|ja|nein)$/i.test(s)) return 'boolean'
  return 'text'
}

export function headerRows(data: string[][]) {
  if (data.length < 2) return 0
  // An empty top-left cell is common for an unnamed index column.
  // Never treat its neighbour as a document title and drop the first record.
  const title = !!data[0][0]?.trim() && cellType(data[0][0])==='text' &&
    data[0].slice(1).every(c=>!c.trim()) && data[1].length > 1 &&
    data[1].every(c=>cellType(c)==='text')
  const first = data[title ? 1 : 0]
  const labels = first.filter(v=>v.trim())
  const header = labels.length > 0 && labels.every(v => cellType(v) === 'text') &&
    new Set(labels).size === labels.length && first.some((v,i) =>
      /^(?:id|index|nr|number|name|titel|datum|preis|zeit|anzahl|nom|title|date|email|nummer|address|stadt|land|ort|spalte|wert|[A-Z])$/i.test(v) ||
      data.slice(title ? 2 : 1,9).some(r => r[i] && cellType(r[i]) !== 'text'))
  return title ? 2 : header ? 1 : 0
}

export const printTables = new WeakMap<HTMLTableElement,{ title?:string; rows:string[][]; heading:boolean }>()

// Only suppress the synthetic gutter. Keep every source column and its original formatting.
export function hasRowIndex(data:string[][], head:number) {
  const name = head ? data[head-1]?.[0]?.trim() : ''
  const named = !!name && /^(?:#|id|index|nr\.?|nummer|lfd\.?\s*nr\.?|row|no\.?|number)$/i.test(name)
  if (name && !named || data.length-head < (named ? 1 : 2)) return false
  let prev = -1
  for (let i=head;i<data.length;i++) {
    const cell = data[i][0]?.trim()
    if (!/^\d+$/.test(cell)) return false
    const n = Number(cell)
    if (!Number.isSafeInteger(n) || n<=prev || (!named && prev<0 && n>1)) return false
    prev = n
  }
  return true
}

function sortable(value:string) {
  const s = value.trim()
  const date = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s)
  if (date) return +date[3]*10000 + +date[2]*100 + +date[1]
  if (cellType(s)!=='number') return s
  const n = s.replace(/\s*[%€$]$/,'')
  const decimal = Math.max(n.lastIndexOf('.'),n.lastIndexOf(','))
  return decimal<0 ? Number(n) : Number(n.slice(0,decimal).replace(/[.,]/g,'')+'.'+n.slice(decimal+1))
}

const collator = new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
export function compareCells(a:string,b:string) {
  const x = sortable(a), y = sortable(b)
  return typeof x==='number' && typeof y==='number' ? x-y : collator.compare(a,b)
}
