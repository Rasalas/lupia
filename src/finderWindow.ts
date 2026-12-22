import { useEffect } from 'react'

// Key codes on macOS.
const arrows: Record<string, number> = { ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126 }

const editing = () => !!document.activeElement?.matches('input:not([type=range],[type=checkbox],[type=radio]), textarea, select, [contenteditable]')

/**
 * Finder keeps the keyboard while its preview is open, so clicking or moving the window never interrupts browsing.
 * The preview borrows it for typing, selected text and full screen (`always`).
 */
export function useFinderKeyboard(enabled: boolean, always: boolean) {
  useEffect(() => {
    if (!enabled) return
    let held = false
    const request = (active: boolean, key?: number) => {
      held = active
      void import('@tauri-apps/api/core').then(({ invoke }) => invoke('preview_keyboard', { active, key })).catch(console.warn)
    }
    const sync = () => {
      const needed = always || editing() || !!getSelection()?.toString()
      if (needed !== held) request(needed)
    }
    // A click changes the focus and selection only after pointerup.
    let timer: ReturnType<typeof setTimeout>
    const later = () => { clearTimeout(timer); timer = setTimeout(sync, 50) }
    const blur = () => { if (held) request(false) }
    const key = (e: KeyboardEvent) => {
      if (!held || always || editing() || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !(e.key in arrows)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      getSelection()?.removeAllRanges()
      request(false, arrows[e.key])
    }
    sync()
    addEventListener('pointerup', later)
    addEventListener('keyup', later)
    addEventListener('blur', blur)
    addEventListener('keydown', key, true)
    return () => {
      clearTimeout(timer)
      removeEventListener('pointerup', later)
      removeEventListener('keyup', later)
      removeEventListener('blur', blur)
      removeEventListener('keydown', key, true)
      if (held) request(false)
    }
  }, [enabled, always])
}

/** Reveals the title near the top edge. `null` means the pointer left the window. */
export function pointerAt(y: number | null) {
  const app = document.querySelector('.app')
  if (!app) return
  const near = app.hasAttribute('data-near-title')
  const threshold = Math.min(72, Math.max(36, innerHeight * .24))
  app.toggleAttribute('data-near-title', y !== null && y <= threshold + (near ? 24 : 0))
  app.toggleAttribute('data-pointer', y !== null)
}

/** WebKit reports no pointer movement in a window without the keyboard, so the native side does. */
export function useFinderPointer(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !('__TAURI_INTERNALS__' in window)) return
    const stop = import('@tauri-apps/api/event')
      .then(({ listen }) => listen<number | null>('finder-pointer', e => pointerAt(e.payload)))
    stop.catch(console.warn)
    return () => { void stop.then(off => off(), () => {}) }
  }, [enabled])
}
