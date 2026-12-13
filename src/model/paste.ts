import { tr } from '../locale'
export const formats = {
  txt: 'Text', md: 'Markdown', csv: 'CSV', tsv: 'TSV', json: 'JSON', html: 'HTML', xml: 'XML',
  sql: 'SQL', js: 'JavaScript', ts: 'TypeScript', py: 'Python', css: 'CSS', yaml: 'YAML', sh: 'Shell',
}
export type Format = keyof typeof formats
export function detectFormat(input: string): Format {
  const text = input.trim().slice(0, 65536)
  if (text.startsWith('{') || text.startsWith('[')) {
    try { JSON.parse(input); return 'json' } catch { /* Also common in Markdown. */ }
  }
  if (/^(?:<!doctype\s+html|<(?:html|head|body|div|p|table|article|section|h[1-6])\b)/i.test(text)) return 'html'
  if (/^(?:<\?xml|<[\w:-]+(?:\s[^>]*)?>[\s\S]*<\/[\w:-]+>)/i.test(text)) return 'xml'
  if (/^(?:create\s+table|insert\s+into|select\s+.+?\s+from|alter\s+table)\b/im.test(text)) return 'sql'
  if (/^(?:#{1,6}\s|[`~]{3}|> |[-*+] |\d+\. |\|?\s*:?-{3,}:?\s*\|)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*/m.test(text)) return 'md'
  const lines = text.split(/\r?\n/, 6).filter(Boolean)
  if (lines.length > 1) for (const delimiter of ['\t',';',',','|']) {
    const count = lines[0].split(delimiter).length
    if (count > 1 && lines.every(line => line.split(delimiter).length === count)) return delimiter === '\t' ? 'tsv' : 'csv'
  }
  if (/^(?:export )?(?:interface|type) \w+/m.test(text)) return 'ts'
  if (/^(?:export )?(?:const |let |function |import .* from )/m.test(text)) return 'js'
  if (/^(?:def \w+\(|from \w+ import |import \w+$)/m.test(text)) return 'py'
  if (/^#!.*\b(?:ba|z)?sh\b/.test(text)) return 'sh'
  return 'txt'
}

export const snippets = new WeakSet<File>()
export function snippet(text: string | File, format: Format) {
  const file = new File([text], tr("Eingefügt.") + format, { type: 'text/plain' })
  snippets.add(file)
  return file
}
