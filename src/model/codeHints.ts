// Keep only today's opaque IDs. A reload or a second window shares the same
// hints, but the quick preview and private sessions never write a history.
export const codeHintKey = 'code-hints-v1'
const limit = 2048
let day = ''
const seen = new Set<string>()

export async function codeHintId(identity:string) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity))
  return Array.from(new Uint8Array(digest,0,16),byte=>byte.toString(16).padStart(2,'0')).join('')
}

export function firstCodeHint(id:string, remember:boolean, today=new Date().toDateString()) {
  if (day!==today) {
    day=today
    seen.clear()
  }
  if (seen.has(id)) return false
  if (seen.size>=limit) seen.delete(seen.values().next().value!)
  seen.add(id)
  if (remember) {
    try {
      const saved=JSON.parse(localStorage.getItem(codeHintKey) ?? 'null')
      const ids:string[]=saved?.day===today && Array.isArray(saved.ids) ? saved.ids : []
      if (ids.includes(id)) return false
      localStorage.setItem(codeHintKey,JSON.stringify({day,ids:[...ids.slice(1-limit),id]}))
    } catch { /* The in-memory set still covers folder navigation. */ }
  }
  return true
}
