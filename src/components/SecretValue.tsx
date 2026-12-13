import { tr } from '../locale'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { EyeOff } from 'lucide-react'
import { hidden } from '../model/privacy'
import { CopyValue, useDismissValue } from './ValueActions'

interface Secret { anchor: HTMLButtonElement; value: string }

function RevealedValue({ anchor, value, close }: Secret & { close: () => void }) {
  const panel = useRef<HTMLSpanElement>(null)
  useDismissValue(anchor, panel, close)
  useLayoutEffect(() => {
    const el = panel.current!
    if (anchor.matches(':focus-visible')) el.querySelector('input')?.focus({preventScroll:true})
    return () => {
      if (el.contains(document.activeElement)) {
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) anchor.focus({preventScroll:true})
        })
      }
    }
  }, [anchor])
  // A read-only field keeps the revealed value out of the source's textContent
  // (also used for printing). Copy always uses the unmodified value.
  const display = value.replace(/\r/g,'\\r').replace(/\n/g,'\\n')
  return <span className="secret-inline" ref={panel}>
    <input aria-label={tr("Angezeigter Wert")} readOnly value={display} spellCheck={false}
      style={{width:Math.max(3, Math.min(48, display.length + .5))+'ch'}} />
    <CopyValue value={value}/>
    <button className="value-action" type="button" title={tr("Wert verbergen")} aria-label={tr("Wert verbergen")}
      onClick={close}><EyeOff size={15}/></button>
  </span>
}

export function useSecretValue() {
  const [selected, show] = useState<Secret>()
  const close = useCallback(() => show(undefined), [])
  const inline = selected?.anchor.parentElement && createPortal(
    <RevealedValue {...selected} close={close}/>, selected.anchor.parentElement)
  return { inline, reveal: (anchor: HTMLButtonElement, value: string) => show({anchor,value}) }
}

export function SecretValue({value}:{value:string}) {
  const {inline,reveal} = useSecretValue()
  return <span className="secret-slot"><button type="button" className="secret-value" title={tr("Klicken zum Anzeigen und Kopieren")}
    aria-label={tr("Wert anzeigen")} onClick={e=>reveal(e.currentTarget,value)}>{hidden}</button>{inline}</span>
}
