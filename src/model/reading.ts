type Position = { index: number; top: number }
const storageKey = 'reading-positions-v1'
function positions(): [string, Position][] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(saved) ? saved.filter((v) => Array.isArray(v) && Number.isInteger(v[1]?.index) && Number.isFinite(v[1]?.top)) : []
  } catch { return [] }
}

export function lastPosition(id: string) {
  return positions().find(([key]) => key === id)?.[1]
}

export function rememberPosition(id: string, value: Position) {
  if (localStorage.getItem('recovery') === 'off') return
  const data = positions().filter(([key]) => key !== id)
  if (value.index || value.top > 0.02) data.unshift([id, value])
  try { localStorage.setItem(storageKey, JSON.stringify(data.slice(0, 100))) } catch { /* Storage is optional. */ }
}
