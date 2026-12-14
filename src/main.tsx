import './polyfills'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { startUpdates } from './updater'
import { isDesktop, onFilesOpened } from './desktop'
import './styles.css'
import { initializePreferences } from './locale'
import { loadPdfBytes } from './pdf/pdfjs'

initializePreferences(isDesktop ? (german, theme) => {
  void import('@tauri-apps/api/core')
    .then(({invoke}) => invoke('set_interface', { german, theme }))
    .catch(error => console.warn('Could not update the native interface', error))
} : undefined)

// showModal() transfers focus immediately. Keep the caret and keyboard target,
// but wait for navigation inside this dialog before drawing a focus ring.
document.addEventListener('keydown', (event) => {
  if (!(event.target instanceof Element) || !['Tab', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
  event.target.closest('dialog[open]')?.setAttribute('data-keyboard-nav', '')
}, true)
document.addEventListener('close', (event) => {
  if (event.target instanceof HTMLDialogElement) event.target.removeAttribute('data-keyboard-nav')
}, true)

// A drag that starts inside the dialog must not close it when released outside.
let backdrop: HTMLDialogElement | null = null
const outside = (e: MouseEvent) => {
  if (!(e.target instanceof HTMLDialogElement) || !e.target.open) return null
  const b = e.target.getBoundingClientRect()
  return e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom ? e.target : null
}
document.addEventListener('pointerdown', (e) => { backdrop = e.button === 0 ? outside(e) : null }, true)
document.addEventListener('click', (e) => {
  const dialog = backdrop
  backdrop = null
  if (dialog && outside(e) === dialog && dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close()
}, true)

// Keep the window and PDF worker warm. A new selection gets fresh document
// state so even a pending password prompt cannot hold up the next file.
function FinderPreview() {
  const [path, setPath] = useState('')
  useEffect(() => {
    let generation = 0
    let live = true
    const refresh = async () => {
      if (!live) return
      const current = ++generation
      const { invoke } = await import('@tauri-apps/api/core')
      const paths = await invoke<string[]>('take_opened_files').catch(() => [])
      if (live && current === generation) setPath(paths[0] ?? '')
    }
    const listening = onFilesOpened(refresh)
    void listening.then(refresh)
    return () => { live = false; void listening.then(unlisten => unlisten()) }
  }, [])
  return <App key={path} quick finderPath={path} />
}

const render = (quick: boolean | 'finder') => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {quick === 'finder' ? <FinderPreview /> : <App quick={quick} />}
  </StrictMode>,
)

if (isDesktop) void import('@tauri-apps/api/core').then(({ invoke }) => invoke<boolean | 'finder'>('quick_preview')).then(async quick=>{
  if (!quick) await startUpdates()
  render(quick)
  if (quick === 'finder') {
    void import('@tauri-apps/plugin-fs').catch(console.warn)
    void warmPreview(import.meta.env.VITE_FINDER_PREVIEW).catch(console.warn)
  }
})
else render(false)

async function warmPreview(sample: string) {
  const pdf = await loadPdfBytes(Uint8Array.from(atob(sample), c => c.charCodeAt(0)))
  try {
    const page = await pdf.getPage(1)
    const canvas = document.createElement('canvas')
    const viewport = page.getViewport({ scale: 1 })
    canvas.width = viewport.width
    canvas.height = viewport.height
    // Print intent avoids waiting for animation frames in a hidden window.
    await page.render({ canvas, viewport, intent: 'print' }).promise
  } finally {
    await pdf.loadingTask.destroy()
  }
}
