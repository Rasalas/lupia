import { tr } from '../locale'
import { useCallback, useRef, useState, type Dispatch } from 'react'
import type { OcrResults } from '../model/ocr'
import type { Page, Sources } from '../model/types'
import type { Action } from '../state'
import { planRecognition } from './scans'

export interface Task {
  label: string
  progress: number | null
  cancel?: () => void
}

interface Deps {
  sources: Sources
  ocr: OcrResults
  dispatch: Dispatch<Action>
  toast: (text: string, note?: boolean) => void
}

const pagesWord = (n: number) => (n === 1 ? tr("Seite") : tr("Seiten"))

/**
 * Reads the text of pages, one run at a time, with its own status beside the app's task so that
 * saving or printing can go on meanwhile. Automatic runs stay quiet unless something fails.
 */
export function useRecognition({ sources, ocr, dispatch, toast }: Deps) {
  const running = useRef(false)
  const generation = useRef(0)
  const [status, setStatus] = useState<Task | null>(null)
  // Also covers checking the pages first, before any status shows.
  const [busy, setBusy] = useState(false)

  const recognise = useCallback(
    async (pages: Page[], auto = false) => {
      if (running.current) return
      running.current = true
      const token = generation.current
      const stale = () => token !== generation.current
      setBusy(true)
      // Checking a long document for text takes a moment; the status only shows if it does.
      const checking = auto ? undefined : setTimeout(() => !stale() && setStatus({ label: tr("Seiten werden geprüft"), progress: null }), 250)
      try {
        const jobs = await planRecognition(pages, sources, ocr).finally(() => clearTimeout(checking))
        if (stale()) return
        if (jobs.length === 0) {
          if (!auto) toast(pages.length === 1 ? tr("Diese Seite hat schon Text oder ist leer.") : tr("Die Seiten haben schon Text oder sind leer."), true)
          return
        }
        await run(jobs, auto, { dispatch, setStatus, toast, stale })
      } finally {
        running.current = false
        setBusy(false)
        setStatus(null)
      }
    },
    [sources, ocr, dispatch, toast],
  )

  return { recognise, status, running: busy, stop: () => { generation.current++; setStatus(null) } }
}

interface RunDeps extends Pick<Deps, 'dispatch' | 'toast'> {
  stale: () => boolean
  setStatus: (status: Task | null) => void
}

async function run(jobs: Awaited<ReturnType<typeof planRecognition>>, auto: boolean, { dispatch, setStatus, toast, stale }: RunDeps) {
  let cancelled = false
  let withText = 0
  let empty = 0
  let finished = 0
  let last = 0
  const show = (fraction: number) => {
    if (stale()) return
    // The engine reports often; the task bar need not follow every step.
    const now = performance.now()
    if (fraction > 0 && fraction < 1 && now - last < 120) return
    last = now
    const label = jobs.length === 1 ? tr("Text wird erkannt") : tr("Text wird erkannt – Seite {0} von {1}", finished + 1, jobs.length)
    setStatus({ label, progress: (finished + fraction) / jobs.length, cancel: cancel })
  }
  const cancel = () => {
    cancelled = true
    setStatus({ label: tr("Wird nach dieser Seite beendet"), progress: null })
  }
  setStatus({ label: tr("Texterkennung wird vorbereitet"), progress: null, cancel })
  try {
    const { recognizePages } = await import('./recognize')
    if (stale() || cancelled) return
    const outcome = await recognizePages(jobs, {
      cancelled: () => cancelled || stale(),
      start: (done) => {
        finished = done
        if (!cancelled) show(0)
      },
      progress: (fraction) => !cancelled && show(fraction),
      page: ({ source, index }, page) => {
        if (stale()) return
        if (page.lines.length) withText++
        else empty++
        dispatch({ type: 'ocr', sourceId: source.id, index, page })
      },
    })
    if (stale()) return
    if (outcome.failed.length) {
      toast(outcome.failed.length === 1 ? tr("Auf einer Seite ist die Texterkennung fehlgeschlagen.") : tr("Auf {0} Seiten ist die Texterkennung fehlgeschlagen.", outcome.failed.length))
    }
    // Nobody asked for an automatic run, so only failures are worth a word.
    if (auto) return
    if (outcome.cancelled) {
      toast(withText ? tr("Abgebrochen. Text auf {0} von {1} {2} erkannt.", withText, jobs.length, pagesWord(jobs.length)) : tr("Abgebrochen."), true)
    } else if (withText) {
      toast(tr("Text auf {0} {1} erkannt. Er lässt sich nun suchen und kopieren, und das gesicherte PDF ist durchsuchbar.", withText, pagesWord(withText)), true)
      if (empty) toast(tr("{0} wurde kein Text gefunden. Liegt eine Seite seitlich, zuerst aufrichten.", empty === 1 ? tr("Auf einer Seite") : tr("Auf {0} Seiten", empty)), true)
    } else if (!outcome.failed.length) {
      toast(tr("Es wurde kein Text gefunden. Liegt die Seite seitlich, zuerst aufrichten."), true)
    }
  } catch (e) {
    console.error(tr("Texterkennung konnte nicht starten"), e)
    if (!auto) toast(tr("Die Texterkennung konnte nicht gestartet werden."))
  }
}
