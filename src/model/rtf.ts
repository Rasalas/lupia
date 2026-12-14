type Style = { bold?: boolean; italic?: boolean; under?: boolean; strike?: boolean; size?: number }
type Run = { text: string; style: Style; attachment?: string; width?: number }
const skip = new Set(
  'fonttbl colortbl stylesheet info pict object objdata header footer headerl headerr footerl footerr filetbl listtable listoverridetable datastore themedata colorschememapping fldinst xmlnstbl generator nonshppict shppict'.split(
    ' ',
  ),
)

// Text and character formatting only. Never resolve a field, link or object.
export function readRtf(bytes: Uint8Array) {
  if (bytes.length > 24 * 1024 * 1024) throw Error()
  const input = new TextDecoder('windows-1252').decode(bytes)
  if (!/^\s*\{\\rtf\d/.test(input)) throw Error()
  const runs: Run[] = []
  let state: { skip: boolean; hidden: boolean; uc: number; style: Style } = {
    skip: false,
    hidden: false,
    uc: 1,
    style: {},
  }
  const stack: (typeof state)[] = []
  let fallback = 0
  let decoder = new TextDecoder('windows-1252')
  function emit(text: string) {
    if (state.skip || state.hidden) return
    if (fallback) {
      const n = Math.min(text.length, fallback)
      text = text.slice(n)
      fallback -= n
    }
    if (!text) return
    const prev = runs.at(-1)
    if (prev?.style === state.style && !prev.attachment) prev.text += text
    else runs.push({ text, style: state.style })
    if (runs.length > 50000) throw Error()
  }
  const token =
    /\{|\}|\\(?:([a-zA-Z]+)(-?\d+)? ?|((?:'[a-fA-F\d]{2})(?:\\'[a-fA-F\d]{2})*)|([\s\S]))|[^{}\\\r\n]+/g
  const symbols: Record<string, string> = {
    '\n': '\n',
    '\r': '\n',
    par: '\n',
    line: '\n',
    tab: '\t',
    cell: '\t',
    row: '\n',
    emdash: '—',
    endash: '–',
    bullet: '•',
    lquote: '‘',
    rquote: '’',
    ldblquote: '“',
    rdblquote: '”',
    '~': ' ',
    _: '‑',
    '{': '{',
    '}': '}',
    '\\': '\\',
  }
  const styles = new Map<string, keyof Style>([
    ['b', 'bold'],
    ['i', 'italic'],
    ['ul', 'under'],
    ['strike', 'strike'],
  ])
  let m
  while ((m = token.exec(input))) {
    const [raw, word, num, hex, mark] = m
    if (raw === '{') {
      if (stack.length > 512) throw Error()
      stack.push(state)
      state = { ...state }
      continue
    }
    if (raw === '}') {
      if (!stack.length) throw Error()
      // AppKit follows a graphic group with a single 0xAC object placeholder.
      if (state.skip && runs.at(-1)?.attachment && bytes[token.lastIndex] === 0xac) token.lastIndex++
      state = stack.pop()!
      fallback = 0
      continue
    }
    if (raw[0] !== '\\') {
      emit(raw)
      continue
    }
    const n = Number(num ?? 1)
    if (word === 'bin') {
      if (n < 0 || n > bytes.length) throw Error()
      token.lastIndex += n
      continue
    }
    if (state.skip) continue
    if (mark === '*' || skip.has(word)) {
      state.skip = true
      continue
    }
    if (word === 'NeXTGraphic') {
      state.skip = true
      if (state.hidden) continue
      // Cocoa writes UTF-8 bytes, either literally or as RTF hexadecimal escapes.
      const start = token.lastIndex
      const part = input.slice(start, start + 1024).match(/^(?:[^\\{}]|\\[{}\\]|\\'[a-fA-F0-9]{2})+/)?.[0]
      if (!part) continue
      const raw = bytes.subarray(start, start + part.length)
      const name: number[] = []
      for (let i = 0; i < raw.length; i++) {
        if (raw[i] !== 92) name.push(raw[i])
        else if (raw[++i] === 39) {
          name.push(parseInt(part.slice(i + 1, i + 3), 16))
          i += 2
        } else name.push(raw[i])
      }
      const attachment = new TextDecoder().decode(Uint8Array.from(name)).trim().normalize()
      const width = Number(input.slice(start + part.length, start + part.length + 64).match(/\\width(\d+)/)?.[1])
      if (attachment && !/[\\/:]/.test(attachment))
        runs.push({ text: '', attachment, style: state.style, width: width > 0 ? width / 15 : undefined })
      if (runs.length > 50000) throw Error()
      continue
    }
    if (hex) {
      const parts = hex.split("\\'")
      emit(decoder.decode(Uint8Array.from(parts, (s, i) => parseInt(i ? s : s.slice(1), 16))))
    } else if (word === 'ansicpg') {
      try {
        decoder = new TextDecoder(n === 65001 ? 'utf-8' : 'windows-' + n)
      } catch {
        /* default codepage */
      }
    } else if (word === 'uc') state.uc = Math.max(0, Math.min(n, 16))
    else if (word === 'u') {
      fallback = 0
      if ((n & 0xffff) !== 0xfffc) emit(String.fromCharCode(n))
      fallback = state.uc
    } else if (word === 'v') state.hidden = n !== 0
    else if (word === 'plain') {
      state.style = {}
      state.hidden = false
    } else if (word === 'fs') state.style = { ...state.style, size: Math.min(3, Math.max(0.5, n / 24)) }
    else if (word === 'ulnone') state.style = { ...state.style, under: false }
    else if (styles.has(word)) state.style = { ...state.style, [styles.get(word)!]: n !== 0 }
    else if (Object.hasOwn(symbols, word || mark)) emit(symbols[word || mark])
  }
  if (!runs.length || stack.length) throw Error()
  return runs
}
