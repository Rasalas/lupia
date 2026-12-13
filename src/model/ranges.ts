/** One-based, inclusive ranges in the requested order. Reject typos instead of silently omitting pages. */
export function pageRange(input: string, count: number): number[] | null {
  const seen = new Set<number>()
  for (const part of input.split(',')) {
    const match = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(part)
    if (!match) return null
    const first = Number(match[1])
    const last = Number(match[2] ?? match[1])
    if (first < 1 || last < first || last > count) return null
    for (let n = first; n <= last; n++) {
      if (seen.has(n)) return null
      seen.add(n)
    }
  }
  return [...seen]
}
