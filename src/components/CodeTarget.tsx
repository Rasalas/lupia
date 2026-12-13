import { createContext, useContext, useEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { codeHintId, firstCodeHint } from '../model/codeHints'

export const CodeHints = createContext({file:'', remember:false})

type Props = ComponentPropsWithoutRef<'button'> & {hint:string}

// Only count visible codes. Repositioning a target in a scrolling HTML mail,
// zooming or remounting a page must not replay the hint.
export function CodeTarget({hint,...props}: Props) {
  const button = useRef<HTMLButtonElement>(null)
  const {file,remember} = useContext(CodeHints)
  useEffect(() => {
    const target = button.current!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    if (reduced.matches) return
    let live = true
    const observer = new IntersectionObserver(async entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      const identity = JSON.stringify([file,hint])
      const id = await codeHintId(identity).catch(()=>null)
      if (!live || reduced.matches) return
      // Without Web Crypto keep a session-only key in memory.
      if (!firstCodeHint(id ?? identity,remember && id!==null)) return
      // A centered circle reaches the corners at the diagonal, regardless of
      // aspect ratio. Leave room for the soft leading edge to pass them.
      const diameter = Math.hypot(target.offsetWidth,target.offsetHeight)
      target.style.setProperty('--wave-size',1.35*diameter+'px')
      target.classList.add('detected')
    })
    observer.observe(target)
    return () => {
      live=false
      observer.disconnect()
      target.classList.remove('detected','show-corners')
    }
  }, [file,hint,remember])
  return <button type="button" className="code-target" {...props} ref={button}
    onAnimationEnd={e=>{
      if (e.animationName==='code-wave') e.currentTarget.classList.replace('detected','show-corners')
      if (e.animationName==='code-lock') e.currentTarget.classList.remove('show-corners')
    }}/>
}
