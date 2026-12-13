import { useSyncExternalStore } from 'react'
import english from './english.json'

export type Language = 'de' | 'en'
export type LanguageChoice = Language | 'system'
export type Theme = 'system' | 'light' | 'dark'

export function resolveLanguage(choice: LanguageChoice, system: string): Language {
  if (choice !== 'system') return choice
  return /^de(?:[-_]|$)/i.test(system) ? 'de' : 'en'
}

function read(key: string) {
  if (typeof window === 'undefined') return null
  try { return localStorage.getItem(key) } catch { return null }
}
function preferences() {
  const language = read('language')
  const theme = read('theme')
  return {
    language: language === 'de' || language === 'en' ? language : 'system',
    theme: theme === 'light' || theme === 'dark' ? theme : 'system',
  } as const
}
let current = preferences()
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined
export const language = () => resolveLanguage(current.language, typeof navigator === 'undefined' ? '' : navigator.language)
const theme = () => current.theme === 'system' ? (media?.matches ? 'dark' : 'light') : current.theme
const listeners = new Set<() => void>()
function subscribe(update: () => void) {
  listeners.add(update)
  return () => { listeners.delete(update) }
}
export const useLanguage = () => useSyncExternalStore(subscribe, language)
export const usePreferences = () => useSyncExternalStore(subscribe, () => current)

let syncDesktop: ((german: boolean, theme: Theme) => void) | undefined
let lastInterface = ''
function apply() {
  const root = document.documentElement
  root.lang = language()
  root.dataset.theme = theme()
  document.querySelector('meta[name=description]')?.setAttribute('content', tr('PDFs bearbeiten und Bilder, Videos, Markdown und Text direkt auf dem Gerät ansehen.'))
  const next = root.lang + current.theme
  if (syncDesktop && next !== lastInterface) {
    lastInterface = next
    syncDesktop(root.lang === 'de', current.theme)
  }
  for (const listener of listeners) listener()
}

export function initializePreferences(onChange?: typeof syncDesktop) {
  syncDesktop = onChange
  apply()
  media?.addEventListener('change', apply)
  window.addEventListener('languagechange', apply)
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === 'language' || event.key === 'theme') {
      current = preferences()
      apply()
    }
  })
}

export function savePreferences(language: LanguageChoice, theme: Theme) {
  localStorage.setItem('language', language)
  localStorage.setItem('theme', theme)
  current = { language, theme }
  apply()
}

// Only pass application labels, never document text, to the translation catalog.
export function tr(key: keyof typeof english, ...values: unknown[]): string {
  const text = language() === 'de' ? key : english[key]
  return values.length ? text.replace(/\{(\d+)\}/g, (_, i) => String(values[i])) : text
}

// Mixed lists also contain invariant identifiers, e.g. A4 and F5.
export function translateLabel(label: string): string {
  return Object.hasOwn(english, label) ? tr(label as keyof typeof english) : label
}
