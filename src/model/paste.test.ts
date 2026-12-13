import '../testGermanLocale'
import { expect, it } from 'vitest'
import { detectFormat } from './paste'
import { attachmentName } from './mail'

it.each([
  ['# Titel\n\n**Beispiel**','md'], ['| A | B |\n| --- | --- |\n| a | b |','md'],
  ['Text mit einem Komma, allein.', 'txt'], ['{ "a": [1,2] }','json'], ['<html><body></body></html>','html'],
  ['A;B\n1;2','csv'], ['A\tB\n1\t2','tsv'], ['SELECT * FROM buch','sql'], ['def test():','py'],
])('erkennt %s als %s', (value, format) => expect(detectFormat(value)).toBe(format))

it('entfernt Pfade, Steuerzeichen und versteckte Namen von Anhängen', () => {
  expect(attachmentName('..\\a/b.pdf')).toBe('b.pdf')
  expect(attachmentName('...')).toBe('Anhang.bin')
  expect(attachmentName('Anhang\u202egpj.exe')).toBe('Anhang_gpj.exe')
})
