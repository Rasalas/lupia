import { expect, it } from 'vitest'
import { staticHtml } from './html'

it('behält statisches HTML und lokale Stile, entfernt aktive Inhalte und Verweise', () => {
  const result = staticHtml(`<meta http-equiv="refresh" content="0;url=https://example.com">
    <style>h1 {color:red}</style><h1 onclick="run()">Titel</h1>
    <a href="https://example.com">Link</a><script>alert(1)</script>
    <img src="file:///tmp/test"><iframe srcdoc="<script>run()</script>"></iframe>`)
  expect(result).toContain("default-src 'none'")
  expect(result).toContain('<h1>Titel</h1>')
  expect(result).toContain('<style>h1 {color:red}</style>')
  expect(result).not.toMatch(/refresh|https:|file:|script|onclick|iframe/)
})

it('ersetzt nur eingebettete Bilder und prüft das Bildformat erneut', () => {
  const result = staticHtml('<img src="cid:test"><img src="cid:bad"><img src="cid:absent">', new Map([
    ['test', 'data:image/png;base64,AAAA'], ['bad', 'https://example.com/hidden'],
  ]))
  expect(result).toContain('<img src="data:image/png;base64,AAAA">')
  expect(result).not.toMatch(/https:|cid:/)
})
