import { tr } from '../locale'
import { useEffect, useState, type RefObject } from 'react'
import { Check, Copy, TriangleAlert } from 'lucide-react'

export function CopyValue({ value, label:action=tr("Kopieren") }: { value: string; label?:string }) {
  const [result, setResult] = useState<'copied' | 'failed'>()
  useEffect(() => {
    if (!result) return
    const reset = setTimeout(() => setResult(undefined), 1800)
    return () => clearTimeout(reset)
  }, [result])
  const Icon = result === 'copied' ? Check : result === 'failed' ? TriangleAlert : Copy
  const label = result === 'copied' ? tr("Kopiert") : result === 'failed' ? tr("Kopieren fehlgeschlagen") : action
  return <button type="button" className="value-action" data-result={result}
    title={label} aria-label={label} aria-live="polite" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setResult('copied') }
      catch { setResult('failed') }
    }}><Icon size={15}/></button>
}

export function useDismissValue(anchor: HTMLElement, panel: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    const outside = (e: Event) => {
      if (!panel.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close() }
    }
    const hide = () => { if (document.hidden) close() }
    document.addEventListener('keydown',key,true)
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('focusin',outside)
    document.addEventListener('scroll',outside,true)
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('resize',close)
    window.addEventListener('blur',close)
    return () => {
      document.removeEventListener('keydown',key,true)
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('focusin',outside)
      document.removeEventListener('scroll',outside,true)
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('resize',close)
      window.removeEventListener('blur',close)
    }
  }, [anchor,panel,close])
}
