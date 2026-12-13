import './polyfills'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { startUpdates } from './updater'
import { isDesktop } from './desktop'
import './styles.css'
import { initializePreferences } from './locale'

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

const render = (quick: boolean) => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App quick={quick} />
  </StrictMode>,
)

if (isDesktop) void import('@tauri-apps/api/core').then(({ invoke }) => invoke<boolean>('quick_preview')).then(async quick=>{
  if (!quick) await startUpdates()
  render(quick)
})
else render(false)
