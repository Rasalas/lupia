import { describe, expect, it } from 'vitest'
import { compareCells, hasRowIndex, headerRows, parseTable } from './table'

describe('Tabellenvorschau', () => {
  it('erhält Dezimalkomma, führende Nullen und mehrzeilige Felder', () => {
    const table = parseTable('Nr;Preis;Name\r\n001;1,20;"a; ""b""\r\nc"\r\n', false)
    expect(table.data).toEqual([['Nr', 'Preis', 'Name'], ['001', '1,20', 'a; "b"\r\nc']])
    expect(table.columns).toBe(3)
  })
  it('berücksichtigt Excel-Trennzeichen, leere Werte und unterschiedlich lange Zeilen', () => {
    expect(parseTable('sep=;\nA;B\n;=1+2;\n', false)).toEqual({ data: [['A', 'B'], ['', '=1+2', '']], columns: 3 })
  })
  it('akzeptiert Kommas und Tabulatoren', () => {
    expect(parseTable('A,B\n"a,b",0', false).data[1]).toEqual(['a,b', '0'])
    expect(parseTable('A\tB\n10,1\t', true).data[1]).toEqual(['10,1', ''])
    expect(parseTable('', false).columns).toBe(0)
  })
})

it('unterscheidet Titel, Kopf und Daten', () => {
  expect(headerRows([['Jahresübersicht'],['Monat','Umsatz'],['Mai','300']])).toBe(2)
  expect(headerRows([['Stadt','Land'],['Bonn','DE']])).toBe(1)
  expect(headerRows([['01','Bonn'],['02','Paris']])).toBe(0)
})

it('erkennt fortlaufende Indizes mit Lücken, auch ohne Überschrift', () => {
  expect(hasRowIndex([['001'],['002'],['004']],0)).toBe(true)
  expect(hasRowIndex([['Nr.'],['100'],['102']],1)).toBe(true)
  expect(hasRowIndex([['Temperatur'],['1'],['2']],1)).toBe(false)
  expect(hasRowIndex([['0'],['1'],['1']],0)).toBe(false)
  expect(hasRowIndex([['Mai'],['Juni']],0)).toBe(false)
})
it('sortiert Zahlen und Daten auch mit Dezimalkomma und Tausendertrennzeichen', () => {
  expect(compareCells('12,8','12,19')).toBeGreaterThan(0)
  expect(compareCells('2.312,54 €','2,311.23 €')).toBeGreaterThan(0)
  expect(compareCells('31.12.2025','1.1.2026')).toBeLessThan(0)
})

it('erhält den ersten Datensatz bei einem Index ohne Spaltennamen', () => {
  const { data } = parseTable(';Name\n1;Mara\n2;Jakob', false)
  const head = headerRows(data)
  expect(head).toBe(1)
  expect(hasRowIndex(data,head)).toBe(true)
  expect(data.slice(head)[0]).toEqual(['1','Mara'])
  expect(headerRows([['1',''],['2','Bonn'],['3','Köln']])).toBe(0)
})

it('verbirgt Zugangsdaten auch in der Druckfassung von Anhängen',async()=>{
  const {maskedTable}=await import('./table')
  const rows=[['Bericht'],['Name','api_key'],['Anna','kein-echter-schluessel']]
  expect(maskedTable(rows,2)).toEqual([rows[0],rows[1],['Anna','••••••••']])
})
