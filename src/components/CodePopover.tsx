import { tr } from '../locale'
import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Barcode, Globe, QrCode } from 'lucide-react'
import { isDesktop, openExternal } from '../desktop'
import { CopyValue, useDismissValue } from './ValueActions'

interface Props {
  anchor: HTMLElement
  label: string
  value: string
  close: () => void
}

function webAddress(value: string) {
  if (!/^https?:\/\//i.test(value)) return
  try {
    const parsed = new URL(value)
    if (!parsed.username && !parsed.password) return parsed.href
  } catch { /* Plain text */ }
}

export function CodePopover({ anchor, label, value, close }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useDismissValue(anchor, panel, close)
  useLayoutEffect(() => {
    const el = panel.current!
    const box = anchor.getBoundingClientRect()
    const viewport = anchor.closest('.viewer,.html-stage')!.getBoundingClientRect()
    // Reserve the hover controls even while hidden. Revealing them must not
    // move the copy/open actions out from under the pointer.
    const title = anchor.closest('.app')?.querySelector('.finder-title')
    const safeTop = Math.max(viewport.top, title?.getBoundingClientRect().bottom ?? viewport.top)
    const view = new DOMRect(viewport.left, safeTop, viewport.width, viewport.bottom - safeTop)
    el.style.maxWidth = Math.max(0, view.width - 16) + 'px'
    el.dataset.compact = String(view.width<400)
    el.style.setProperty('--available', Math.max(34, view.height - (view.width<400 ? 72 : 32))+'px')
    const { width, height } = el.getBoundingClientRect()
    const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max,n))
    const page = anchor.closest('.viewer-page')?.getBoundingClientRect() ?? view
    const left=Math.max(view.left,page.left)+8, right=Math.min(view.right,page.right)-8
    const top=Math.max(view.top,page.top)+8, bottom=Math.min(view.bottom,page.bottom)-8
    const center=box.left+(box.width-width)/2
    const x = right-left>=width ? clamp(center,left,right-width) : clamp(center,view.left+8,view.right-width-8)
    const belowY=box.bottom+10, aboveY=box.top-height-10
    // Prefer the visible part of this sheet, even when only a sliver of
    // the neighbouring page is visible. A small photo may need outside space.
    const above = belowY+height>bottom && (aboveY>=top ||
      (belowY+height>view.bottom-8 && box.top-view.top>view.bottom-box.bottom))
    const y = clamp(above?aboveY:belowY, view.top+8, view.bottom-height-8)
    el.style.left = x + 'px'
    el.style.top = y + 'px'
    el.dataset.above = String(above)
    // Let the pointer travel slowly from the code to its actions.
    const bridge = above ? box.top - height - y : y - box.bottom
    el.style.setProperty('--bridge', Math.max(0, bridge + 2) + 'px')
  }, [anchor,failed,value])

  const url = webAddress(value)
  const address = url && /^(https?:\/\/)([^/?#]+)([\s\S]*)$/i.exec(value)
  const Icon = url ? Globe : /QR/i.test(label) ? QrCode : Barcode
  const open = <>{tr("Öffnen")}<ArrowUpRight size={14} strokeWidth={2.2}/></>
  return <div className="value-popover" role="group" tabIndex={-1} aria-label={label} ref={panel}
    onPointerDown={e=>e.stopPropagation()}>
    <Icon className="code-kind" size={17} aria-hidden="true"/>
    <p dir={url ? 'ltr' : 'auto'}>{address
      ? <><span>{address[1]}</span><strong>{address[2]}</strong>{address[3]}</>
      : value}</p>
    <footer onMouseDown={e=>e.preventDefault()}>
      <CopyValue value={value}/>
      {url && (isDesktop
        ? <button className="code-open" onClick={()=>void openExternal(url).catch(()=>setFailed(true))}>{open}</button>
        : <a className="code-open" href={url} rel="noopener noreferrer" target="_blank">{open}</a>)}
    </footer>
    {failed && <span role="alert">{tr("Link konnte nicht geöffnet werden.")}</span>}
  </div>
}
