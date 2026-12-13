import { applyEdits, format, parseTree, type Node, type ParseError } from 'jsonc-parser'

export const hidden = '••••••••'
export function sensitive(key: string) {
  return /(?:passw(?:or)?d|passphrase|kennwort|passwort|secret|token|apikey|accesskey|privatekey|clientid|authorization|credential|connectionstring|databaseurl|cookie|bearer|authkey|sessionid|signingkey|^pwd$)/i.test(key.replace(/[\W_]/g,''))
}

function unquote(s:string) {
  const match = /^(["'])([\s\S]*)\1$/.exec(s.trim())
  return match ? match[2] : s.trim()
}

// Pass only opaque tokens to the syntax highlighter. The original values stay
// in memory, outside of the HTML, copied source and printed document.
export function protectedSource(text:string, ext:string) {
  const secrets = new Map<string,string>()
  const prefix = 'MASK' + crypto.randomUUID().replaceAll('-','') + 'V'
  const masked = codePreview(text, ext, value => {
    if (secrets.has(value)) return value
    const token = prefix + secrets.size + 'X'
    secrets.set(token,value)
    return token
  })
  return {masked,secrets}
}

export const maskToken = /MASK[a-f0-9]{32}V\d+X/g

export function codePreview(text: string, ext: string, mask: (value:string)=>string = ()=>hidden) {
  if (ext === 'env') return text.split(/\r?\n/).map(line => {
    const pair = /^(\s*(?:export\s+)?[\w.-]+\s*=)/.exec(line)
    return pair ? pair[1] + mask(unquote(line.slice(pair[1].length))) : line.trim() ? mask(line) : ''
  }).join('\n')
  if (/^jsonc?$/.test(ext)) {
    try {
      const errors: ParseError[] = []
      const root = parseTree(text, errors, { allowTrailingComma: true })
      const edits: { offset: number; length: number; content: string }[] = []
      const walk = (n: Node) => {
        if (n.type === 'property' && n.children?.[1] && sensitive(n.children[0].value)) {
          const { offset, length, type, value } = n.children[1]
          const raw = type === 'string' ? value : text.slice(offset,offset+length)
          edits.push({ offset, length, content: JSON.stringify(mask(raw)) })
        } else n.children?.forEach(walk)
      }
      if (root) walk(root)
      text = applyEdits(text, edits)
      if (root && !errors.length && ext === 'json') return maskEmbedded(text,mask)
    } catch { return hidden }
  }
  if (/^(html?|sql)$/.test(ext)) return text
  return maskEmbedded(text.replace(/(?<![\w.-])((?:["']?[\w.-]+["']?)\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\r\n,;}]+)/g,
    (all, key: string) => sensitive(key) ? key + JSON.stringify(mask(unquote(all.slice(key.length)))) : all),mask)
}

function maskEmbedded(text: string, mask:(value:string)=>string) {
  return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, value=>mask(value))
    .replace(/(\b\w+:\/\/[^\s/:@]+:)[^\s/@]+@/g,(all,start:string)=>start+mask(all.slice(start.length,-1))+'@')
}

export function prettyJson(text: string) {
  try {
    if (text.length > 1024 * 1024) return text
    // Format tokens, keeping duplicate keys, comments and integer precision.
    return applyEdits(text, format(text, undefined, { insertSpaces: true, tabSize: 2, eol: '\n' }))
  } catch { return text }
}
