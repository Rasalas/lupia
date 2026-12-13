/** Use the same line breaks for indexing and for mapping hits back to pdf.js spans. */
export function textLines<T>(items: ({ str: string; hasEOL: boolean } | { type: string })[], value: (text: string, index: number) => T): T[][] {
  const lines: T[][] = []
  let line: T[] = []
  let index = 0
  for (const item of items) {
    if (!('str' in item)) continue
    line.push(value(item.str, index++))
    if (item.hasEOL) {
      lines.push(line)
      line = []
    }
  }
  if (line.length) lines.push(line)
  return lines
}
