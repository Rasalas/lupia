export interface LogSource {
  size: number
  read(start: number, end: number): Promise<Uint8Array>
}

export async function logReader(source: LogSource) {
  const bom = await source.read(0, Math.min(3, source.size))
  const encoding = bom[0] === 255 && bom[1] === 254 ? 'utf-16le'
    : bom[0] === 254 && bom[1] === 255 ? 'utf-16be' : 'utf-8'
  const step = encoding === 'utf-8' ? 1 : 2
  const head = step === 2 ? 2 : bom[0] === 239 && bom[1] === 187 && bom[2] === 191 ? 3 : 0
  const decode = (bytes: Uint8Array) => new TextDecoder(encoding, {ignoreBOM:true}).decode(bytes)
  return {
    size: source.size,
    full: async () => decode(await source.read(head, source.size)),
    // The cursor is an exclusive byte position. Never read an entire long line
    // just to display the end of a log with no line breaks.
    async page(end = source.size) {
      const start = Math.max(head, end - 128 * 1024 + end % step)
      const bytes = await source.read(start, end)
      if (bytes.length !== end-start) throw new Error('Log truncated')
      const unit = (i:number) => step === 1 ? bytes[i] : encoding === 'utf-16le'
        ? bytes[i] | bytes[i+1]<<8 : bytes[i]<<8 | bytes[i+1]
      let offset = 0, lines = 0
      for (let i = bytes.length - bytes.length % step - step; i >= 0; i -= step) {
        if (unit(i) !== 10 || i + step === bytes.length) continue
        offset = i + step
        if (++lines === 500) break
      }
      if (start === head && lines < 500) offset = 0
      if (!offset && start > head) {
        // Align oversized lines at a code point, even when pages split emoji.
        if (step === 1) {
          while (offset < 3 && (bytes[offset] & 0xc0) === 0x80) offset++
        } else if ((unit(0) & 0xfc00) === 0xdc00) offset = 2
      }
      return {text:decode(bytes.subarray(offset)), before:start + offset > head ? start + offset : 0}
    },
  }
}

const levels:Record<string,string> = {
  TRACE:'debug', DEBUG:'debug', INFO:'info', NOTICE:'info', WARN:'warn', WARNING:'warn',
  ERROR:'error', ERR:'error', FATAL:'error', CRITICAL:'error', PANIC:'error',
}

// Highlight only a line's timestamp and first level. Preserve every text offset
// for selection and notes. No parsing of HTML or escape codes from the log.
export function logTokens(text:string) {
  const tokens:{start:number;end:number;kind:string}[]=[]
  let pos=0
  for (const line of text.split('\n')) {
    const prefix=line.slice(0,160)
    const time=/^\s*\[?(?:(?:\d{4}-\d{2}-\d{2}[T ]|[A-Z][a-z]{2}\s+\d{1,2} ))?\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?/.exec(prefix)
    if (time) tokens.push({start:pos,end:pos+time[0].length,kind:'time'})
    const level=/\b(?:TRACE|DEBUG|INFO|NOTICE|WARN(?:ING)?|ERR(?:OR)?|FATAL|CRITICAL|PANIC)\b/i.exec(prefix)
    if (level) tokens.push({start:pos+level.index,end:pos+level.index+level[0].length,kind:levels[level[0].toUpperCase()]})
    pos+=line.length+1
  }
  return tokens
}
