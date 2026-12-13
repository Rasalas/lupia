import { expect, it } from 'vitest'
import { codePreview, prettyJson } from './privacy'

it('maskiert verschachtelte Werte vor der Anzeige und bewahrt die Genauigkeit von JSON-Zahlen', () => {
  const data = '{"client_secret":"demo","x":[{"accessToken":"other"}],"number":9007199254740993,"foo":true}'
  const output = prettyJson(codePreview(data,'json'))
  expect(output).not.toMatch(/demo|other/)
  expect(output).toContain('\n  "number": 9007199254740993')
  expect(JSON.parse(output).foo).toBe(true)
})
it('schützt Umgebungsdateien inklusive Fortsetzungszeilen und Konfigurationsdateien', () => {
  expect(codePreview('export NAME=demo\nmore\nPASS="more"','env')).not.toMatch(/demo|more/)
  expect(codePreview('api_key: abc123','yaml')).not.toContain('abc123')
})

it('keeps long JSON strings intact and masks the password in a connection URL', () => {
  const blob = 'A'.repeat(100000)
  const data = JSON.stringify({blob,endpoint:'https://demo:pass@example.org'})
  const result = JSON.parse(codePreview(data,'json'))
  expect(result.blob).toBe(blob)
  expect(result.endpoint).not.toContain('pass')
})

it('keeps individual values out of the highlighted source and preserves their copyable contents', async () => {
  const { protectedSource, maskToken } = await import('./privacy')
  const json = '{"password":"a\\nb","token":9007199254740993,"endpoint":"https://demo:secret@example.org"}'
  const {masked,secrets} = protectedSource(json,'json')
  expect(masked).not.toMatch(/9007199254740993|secret|a\\nb/)
  expect(prettyJson(masked).match(maskToken)?.map(key=>secrets.get(key))).toEqual(['a\nb','9007199254740993','secret'])
  const env = protectedSource('PASSWORD="alpha beta"\nNAME=other','env')
  expect([...env.secrets.values()]).toEqual(['alpha beta','other'])
})
