import { ArrowLeft, Play } from 'lucide-react'
import { mediaKey as handleMediaKey } from './components/Playback'
import { Presentation } from './components/Presentation'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { detectFormat, formats, snippet, snippets, type Format } from './model/paste'
import { pagePng } from './components/AreaCopy'
import { PlacedPages, type MarkupStyle, type Signature, type Tool } from './components/AnnotationLayer'
import { Shortcuts, readBindings, commandIds, chord, shortcutLabel } from './components/Shortcuts'
import { PrintDialog, DocumentProof } from './components/PrintDialog'
import type { PrintSettings } from './model/print'
import { Highlights } from './components/Highlights'
import { CodeHints } from './components/CodeTarget'
import { codeHintKey } from './model/codeHints'
import { CertificateDialog } from './components/CertificateDialog'
import { AboutDialog } from './components/AboutDialog'
import { Bookmarks } from './components/Bookmarks'
import { BottomBar } from './components/BottomBar'
import { ExportDialog, type ExportMode } from './components/ExportDialog'
import { InvoiceBar, InvoicePanel, InvoicePreview } from './components/InvoicePanel'
import { containsInvoice, originalInvoice, originalPdf, type InvoiceFile } from './model/invoice'
import { hasRedactions } from './model/redactions'
import { EmptyState } from './components/EmptyState'
import { MarkupBar } from './components/MarkupBar'
import { Jbig2Dialog } from './components/Jbig2Dialog'
import { PasswordDialog } from './components/PasswordDialog'
import { SignatureDialog } from './components/SignatureDialog'
import { Icon, type IconName } from './components/icons'
import { Menu, type MenuItem } from './components/Menu'
import type { PageActions } from './components/PageHover'
import { PAGES_MIME, Sidebar } from './components/Sidebar'
import { Viewer, type ActiveHit, type CropRequest, type Markup, type Zoom } from './components/Viewer'
import { displayedSize } from './model/crop'
import { pageNumbers } from './model/pages'
import { SignatureFileError, exportSignatures, importSignatures } from './model/signatures'
import type { Page, Point, Rect } from './model/types'
import { isScan } from './ocr/scans'
import { useRecognition, type Task } from './ocr/useRecognition'
import type { ExportRequest } from './pdf/files'
import type { CompressStats } from './pdf/compress'
import { A4, ACCEPT, ImportError, blankSource, importFile } from './pdf/import'
import { releaseSource } from './pdf/pdfjs'
import { countMatches, normalizeQuery, pageStrings } from './pdf/text'
import { clearSession, hasEdits, loadSession, saveSession, type Session } from './persist'
import { FileSidebar } from './components/FileSidebar'
import { FolderBar } from './components/FolderBar'
import { FilePreview } from './components/FilePreview'
import { fileType, makeFolder, previewType, previewTypes, visibleFiles, webFolder, type Folder, type FolderEntry } from './model/folder'
import { rememberRecent, forgetRecent, reopenRecent, chooseFolder, combinedPicker, dismissPreview, folderFor, pathOf, chooseFiles, isDesktop, onFilesOpened, printDocument, download, takeOpenedFiles } from './desktop'
import { COMPACT, useMedia } from './useMedia'
import { findAnnotation, initialState, pagesOf, reducer, type State, type Action } from './state'
import type { Annotation } from './model/types'

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4]
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent)
const MOD = isMac ? '⌘' : 'Strg+'


interface Toast {
  id: number
  text: string
  note?: boolean
  action?: { label: string; run: () => void }
}

interface PasswordRequest {
  id: number
  name: string
  wrong: boolean
  answer: (password: string | null) => void
}

type MenuState = { x: number; y: number } & (
  /** `from` is the page whose hover actions opened it, `on` the page of a context menu. */
  | { kind: 'page'; from?: string; on?: string }
  | { kind: 'file'; entry: FolderEntry }
  | { kind: 'gap'; at: number }
  | { kind: 'document' | 'more' | 'zoom' | 'open' }
)

export default function App({ quick = false }: { quick?: boolean }) {
  const [state, dispatch] = useReducer(reducer, initialState)
  const pages = pagesOf(state)
  const redacted = useMemo(() => hasRedactions(pages), [pages])
  const selection = useMemo(() => new Set(state.selection), [state.selection])
  const selectedPages = pages.filter((p) => selection.has(p.id))
  const pagesRef = useRef(pages)
  pagesRef.current = pages

  const [zoom, setZoom] = useState<Zoom>('fit')
  const [scale, setScale] = useState(1)
  const [scrollRequest, setScrollRequest] = useState(0)
  const [sideMode, setSideMode] = useState<'files' | 'pages'>('files')
  const paused = useRef(false)
  const [sidebarOpen, setSidebarOpen] = useState(() => innerWidth > 820)
  const [bindings, setBindings] = useState(readBindings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [proof,setProof] = useState<{bytes:Uint8Array;title:string}>()
  const [printOpen, setPrintOpen] = useState(false)
  const [highlightsOpen, setHighlightsOpen] = useState(false)
  const [editNote, setEditNote] = useState<{ pageId: string; id: string } | null>(null)
  const [certificateOpen, setCertificateOpen] = useState(false)
  const [areaPage, setAreaPage] = useState<string>()
  const [xmlInvoice, setXmlInvoice] = useState<InvoiceFile>()
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const invoiceCompact = useMedia('(max-width: 1080px)')
  const [bookmarksOpen, setBookmarksOpen] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(() => Math.max(165, Number(localStorage.getItem('sidebarWidth')) || 200))
  const [menu, setMenu] = useState<MenuState | null>(null)
  const compact = useMedia(COMPACT)
  const narrow = useMedia('(max-width: 530px)')
  const [searchOpen, setSearchOpen] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [cropping, setCropping] = useState<CropRequest | null>(null)
  const [task, setTask] = useState<Task | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [dropping, setDropping] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const signatureInput = useRef<HTMLInputElement>(null)
  const [exportMode, setExportMode] = useState<ExportMode | null>(null)
  const insertAt = useRef<number | null>(null)
  // Saving starts only once the user has decided about a stored session, so it is never overwritten by accident.
  const [recovery, setRecovery] = useState(() => localStorage.getItem('recovery') !== 'off')
  const [persisting, setPersisting] = useState(false)

  const [markupOpen, setMarkupOpen] = useState(false)
  const [folder, setFolder] = useState<Folder>()
  const [preview, setPreview] = useState<File>()
  const [previewId, setPreviewId] = useState(0)
  const [previewError, setPreviewError] = useState('')
  const [presenting,setPresenting] = useState<number>()
  const [focus, setFocus] = useState(false)
  const folderInput = useRef<HTMLInputElement>(null)
  const drafts = useRef(new Map<FolderEntry, State>())
  const latest = useRef(state)
  latest.current = state
  const files = useMemo(() => folder ? visibleFiles(folder) : [], [folder])
  const edited = new Set(drafts.current.keys())
  const changed = (doc: State) => hasEdits(doc.title, pagesOf(doc), doc.sources, doc.fields)
  if (folder && pages.length && changed(state)) edited.add(folder.current)
  const [tool, setTool] = useState<Tool>('select')
  const [style, setStyle] = useState<MarkupStyle>({ color: '#e5383b', width: 2, size: 14 })
  const [highlightColor, setHighlightColor] = useState('#ffd400')
  // Bumped on every tap on the highlighter, so it also applies when already active (touch has no mouseup after selecting).
  const [highlightRequest, setHighlightRequest] = useState(0)
  const [signatures, setSignatures] = useState<Signature[]>(() => {
    if (quick) return []
    try {
      return JSON.parse(localStorage.getItem('signatures') ?? '[]')
    } catch {
      return []
    }
  })
  const [signature, setSignature] = useState<Signature | null>(null)
  const [signatureDialog, setSignatureDialog] = useState(false)
  const [about, setAbout] = useState(false)
  const [jbig2Warning, setJbig2Warning] = useState(false)
  useEffect(() => { if (!quick) localStorage.setItem('signatures', JSON.stringify(signatures)) }, [quick, signatures])

  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ query: string; pages: Map<string, number>; scans: string[]; done: boolean }>({ query: '', pages: new Map(), scans: [], done: true })
  const [activeHit, setActiveHit] = useState<ActiveHit | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const q = normalizeQuery(query)

  const toast = useCallback((text: string, note = false, action?: Toast['action']) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, note, action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000)
  }, [])

  const { recognise, stop, status: readStatus, running: reading } = useRecognition({ sources: state.sources, ocr: state.ocr, dispatch, toast })

  useEffect(() => {
    const previous = state.sources
    return () => {
      for (const id of Object.keys(previous)) {
        if (!latest.current.sources[id]) releaseSource(id)
      }
    }
  }, [state.sources])

  // An offer to start something has served its purpose once something runs.
  useEffect(() => {
    if (task || reading) setToasts((all) => all.filter((t) => !t.action))
  }, [task, reading])
  const recogniseRef = useRef(recognise)
  recogniseRef.current = recognise

  // Scans get their text as soon as they are open; on phones only when asked, for data and battery.
  // Each page and turn is tried once, so a cancelled run does not start again by itself.
  const tried = useRef(new Set<string>())
  useEffect(() => {
    if (quick || (compact && !isDesktop) || reading) return
    const key = (p: Page) => `${p.sourceId}:${p.index}:${p.rotation}`
    const fresh = pages.filter((p) => !tried.current.has(key(p)))
    if (fresh.length === 0) return
    // After the pages have had a moment to render.
    const t = setTimeout(() => {
      for (const p of fresh) tried.current.add(key(p))
      recognise(fresh, true)
    }, folder && folder.entries.length > 1 ? 2500 : 1000)
    return () => clearTimeout(t)
  }, [quick, folder, compact, reading, pages, recognise])

  useEffect(() => {
    if (quick) return
    if (localStorage.getItem('recovery') === 'off') {
      setPersisting(true)
      return
    }
    loadSession().then((s) => {
      if (s?.pages.length && localStorage.getItem('recovery') !== 'off') setSession(s)
      else setPersisting(true)
    })
  }, [quick])

  // Browsing untouched siblings must not overwrite a real edit with a preview.
  const recoverable = useMemo(() => hasEdits(state.title, pages, state.sources, state.fields),
    [pages, state.title, state.sources, state.fields])
  const pendingDraft = recoverable ? state : Array.from(drafts.current.values()).at(-1)
  const draftPages = pendingDraft && pagesOf(pendingDraft)
  const draftTitle = pendingDraft?.title
  const draftSources = pendingDraft?.sources
  const draftFields = pendingDraft?.fields
  const draftOcr = pendingDraft?.ocr
  useEffect(() => {
    if (quick || !recovery) return
    if (!persisting) {
      if (draftPages && session) { setSession(null); setPersisting(true) }
      return
    }
    if (!draftPages || !draftSources || draftTitle === undefined) {
      void clearSession().catch(() => undefined)
      return
    }
    const t = setTimeout(() => saveSession(draftTitle, draftPages, draftSources, draftFields, draftOcr), 600)
    return () => clearTimeout(t)
  }, [quick, persisting, recovery, session, draftPages, draftTitle, draftSources, draftFields, draftOcr])

  // Show the pages an edit touched. Annotation edits leave the view where it is.
  const layoutKey = pages.map((p) => `${p.id}:${p.rotation}:${p.crop ? Object.values(p.crop) : ''}`).join()
  useEffect(() => setScrollRequest((n) => n + 1), [layoutKey])

  useEffect(() => {
    document.title = pages.length ? `${state.title || 'Unbenannt'} – Vorschau` : 'Vorschau'
  }, [pages.length, state.title])

  useEffect(() => setActiveHit(null), [q, pages, state.sources])

  // Also runs when text is recognised, without taking the user off the hit they are on.
  useEffect(() => {
    if (!q) {
      setHits({ query: '', pages: new Map(), scans: [], done: true })
      return
    }
    let live = true
    const t = setTimeout(async () => {
      const found = new Map<string, number>()
      const scans: string[] = []
      for (const [i, page] of pages.entries()) {
        let n = 0
        try {
          const source = state.sources[page.sourceId]
          const read = state.ocr[page.sourceId]?.[page.index]
          const items = await pageStrings(source, page.index, read)
          n = countMatches(items, q)
          if (isScan(source, !!read, items)) scans.push(page.id)
        } catch (e) {
          console.error(e)
        }
        if (!live) return
        if (n) found.set(page.id, n)
        if (i % 25 === 24) setHits({ query: q, pages: new Map(found), scans: [...scans], done: false })
      }
      setHits({ query: q, pages: found, scans, done: true })
    }, 150)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, pages, state.sources, state.ocr])

  // Once per search, say that scans without text were left out.
  const scansNoted = useRef(false)
  useEffect(() => {
    if (!q) scansNoted.current = false
    if (!hits.done || hits.query !== q || hits.scans.length === 0 || scansNoted.current || reading) return
    scansNoted.current = true
    const n = hits.scans.length
    const scanPages = pagesRef.current.filter((p) => hits.scans.includes(p.id))
    toast(
      `${n === 1 ? 'Eine Seite ist ein Scan ohne Text und wird' : `${n} Seiten sind Scans ohne Text und werden`} bei der Suche übergangen.`,
      true,
      { label: 'Text erkennen', run: () => recogniseRef.current(scanPages) },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hits, q, reading])

  const hitOrder = useMemo(
    () => pages.flatMap((p) => Array.from({ length: hits.pages.get(p.id) ?? 0 }, (_, n) => ({ pageId: p.id, n }))),
    [pages, hits],
  )
  const activeIndex = activeHit ? hitOrder.findIndex((h) => h.pageId === activeHit.pageId && h.n === activeHit.n) : -1

  const jump = (dir: 1 | -1) => {
    if (hitOrder.length === 0) return
    let i = activeIndex
    if (i < 0) {
      // Start from the page being read rather than the top of the document.
      const from = Math.max(0, pages.findIndex((p) => p.id === state.current))
      const pos = new Map(pages.map((p, k) => [p.id, k]))
      i = hitOrder.findIndex((h) => pos.get(h.pageId)! >= from)
      if (i < 0) i = 0
      if (dir < 0) i = (i - 1 + hitOrder.length) % hitOrder.length
    } else {
      i = (i + dir + hitOrder.length) % hitOrder.length
    }
    setActiveHit({ ...hitOrder[i], nonce: Date.now() })
  }

  // Reveal the first hit as soon as one is known, like a browser's find bar.
  useEffect(() => {
    if (!activeHit && hits.query === q && hitOrder.length) jump(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hitOrder])

  const lastSelectedIndex = () => {
    const last = pages.findLastIndex((p) => selection.has(p.id))
    return last < 0 ? pages.length : last + 1
  }

  const readDocument = (file: File) => importFile(file, {
    askPassword: ({ name, wrong }) => new Promise((answer) => setPasswordRequest({ id: Math.random(), name, wrong, answer })),
    notify: (text) => toast(text, true),
  })

  const switching = useRef(false)
  const showEntry = async (next: Folder, loaded?: File, closing = false) => {
    if (switching.current || task || cropping) return
    switching.current = true
    setTask({ label: `„${next.current.name}“ wird geladen`, progress: null })
    try {
      let doc = drafts.current.get(next.current)
      let media: File | undefined
      let failure = ''
      if (!doc) {
        try {
          const file = loaded ?? await next.current.load()
          if (previewType(file.name) && !/\.(pptx|odp)$/i.test(file.name)) {
            media = file
            doc = initialState
          } else {
            const sources = await readDocument(file)
            if (!sources.length) return
            doc = reducer(initialState, { type: 'import', sources, before: null })
          }
        } catch (e) {
          if (next.entries.length < 2) throw e
          // Keep the folder controls available even if a sibling is corrupt or has disappeared.
          failure = e instanceof ImportError ? e.message : `„${next.current.name}“ konnte nicht geöffnet werden.`
          media = new File([], next.current.name)
          doc = initialState
        }
      }
      // Only switch after a successful read. Cancelled password prompts leave the old document intact.
      if (!closing && folder && folder.entries === next.entries && pagesOf(latest.current).length && changed(latest.current)) {
        drafts.current.set(folder.current, latest.current)
      }
      drafts.current.delete(next.current)
      stop()
      setAreaPage(undefined)
      setHighlightsOpen(false)
      setEditNote(null)
      const recentPath = next.directoryPath ?? next.current.path
      if (recentPath && !failure && !quick && recovery && !closing && folder?.entries!==next.entries) {
        void rememberRecent(recentPath).catch(()=>{})
      }
      setFolder(next)
      setPreviewError(failure)
      let standalone: InvoiceFile | undefined
      if (media && /\.xml$/i.test(media.name) && media.size <= 2 * 1024 * 1024) {
        try {
          const { parseInvoice } = await import('./pdf/invoice')
          const xml = new Uint8Array(await media.arrayBuffer())
          const data = parseInvoice(xml)
          if (data) standalone = { kind: 'invoice', filename: media.name, xml, data }
        } catch { /* Non-invoice XML remains available as source. */ }
      }
      setXmlInvoice(standalone)
      setPreview(media)
      setPreviewId(id => id + 1)
      setToasts((all) => all.filter((t) => !t.action))
      dispatch({ type: 'switchDocument', document: doc })
      setZoom(fileType(next.current.name).startsWith('image/') || /\.(pptx|odp)$/i.test(next.current.name) || quick ? 'page' : 'fit')
      setSideMode('files')
      setSelecting(false)
      if (compact || quick || next.entries !== folder?.entries) {
        setSidebarOpen(!compact && !quick && (next.entries.length > 1 || pagesOf(doc).length > 1))
      }
      setQuery('')
      setSearchOpen(false)
      setInvoiceOpen(false)
      setBookmarksOpen(false)
      setMarkupOpen(false)
      setTool('select')
      setMenu(null)

    } catch (e) {
      toast(e instanceof ImportError ? e.message : `„${next.current.name}“ konnte nicht geöffnet werden.`)
    } finally {
      switching.current = false
      setPasswordRequest(null)
      setTask(null)
    }
  }

  const step = (direction: -1 | 1) => {
    if (!folder) return
    const current = files[files.indexOf(folder.current) + direction]
    if (current) void showEntry({ ...folder, current })
  }

  const browse = (next: Folder | undefined | null) => {
    if (next && (edited.size || (pages.length && !folder && recoverable))) return toast('Bitte schließe zuerst die bearbeiteten Dateien.')
    if (next) void showEntry(next)
    else if (next === undefined) toast('In diesem Ordner wurden keine unterstützten Dateien gefunden.')
  }

  const openFolder = () => {
    if (!isDesktop) return folderInput.current?.click()
    void chooseFolder().then(browse).catch(() => toast('Ordner konnte nicht geöffnet werden.'))
  }

  const openSelection = async (selection: File[]) => {
    const file = selection[0]
    const existing = folder?.entries.find((entry) => entry.path && entry.path === pathOf(file))
    if (existing && folder) {
      if (existing !== folder.current) await showEntry({ ...folder, current: existing, imagesOnly: folder.imagesOnly && fileType(file.name).startsWith('image/') }, file)
      return
    }
    if (edited.size || (pages.length && !folder && recoverable)) {
      toast('Bitte sichere deine Änderungen und schließe das Dokument zuerst.')
      return
    }
    const siblings = selection.length === 1 && fileType(file.name) !== 'application/pdf'
      ? await folderFor(file).catch(() => undefined) : undefined
    const entries = selection.map((f) => ({ name: f.name, load: async () => f, path: pathOf(f) }))
    const next = siblings ?? makeFolder('Auswahl', entries, selection.length === 1 ? file.name : undefined)
    if (next) await showEntry(next, selection.length === 1 ? file : undefined)
    else toast('Dieses Dateiformat wird nicht unterstützt.')
  }

  // Imports run one after another, so files dropped in quick succession keep their order.
  const importQueue = useRef(Promise.resolve())
  const queued = useRef(0)
  const importFiles = (files: File[], at: number, external = false) => {
    if (files.length === 0 || (quick && !external)) return
    if (files.some((f) => previewType(f.name)) || (files.length === 1 && (external || (!pagesRef.current.length && !queued.current)) && fileType(files[0].name))) {
      void openSelection(files)
      return
    }
    if (!pages.length && drafts.current.size) return toast('Bitte schließe zuerst die bearbeiteten Dateien.')
    if (switching.current) return
    // Anchored to a page rather than an index, which an import still ahead in the queue would shift.
    const before = pagesRef.current[at]?.id ?? null
    queued.current += files.length
    importQueue.current = importQueue.current.then(() => runImport(files, before)).catch(console.error)
  }

  const runImport = async (files: File[], before: string | null) => {
    let cancelled = false
    const cancel = () => (cancelled = true)
    const sources = []
    let processed = 0
    for (const [i, file] of files.entries()) {
      if (cancelled) break
      const more = queued.current - 1
      setTask({
        label: `„${file.name}“ wird geladen${more > 0 ? ` (noch ${more})` : ''}`,
        progress: files.length > 1 ? i / files.length : null,
        cancel,
      })
      try {
        const added = await readDocument(file)
        sources.push(...added)
      } catch (e) {
        console.error(e)
        toast(e instanceof ImportError ? e.message : `„${file.name}“ konnte nicht importiert werden.`)
      } finally {
        setPasswordRequest(null)
        queued.current--
        processed++
      }
    }
    // Files skipped by cancelling no longer count as waiting.
    queued.current -= files.length - processed
    setTask(null)
    if (cancelled || !sources.length) return
    if (!pagesRef.current.length) {
      setFolder(undefined)
      setPreview(undefined)
      setSidebarOpen(!compact)
    }
    setSession(null)
    setPersisting(true)
    dispatch({ type: 'import', sources, before })
  }

  const openNew = () => {
    if (task || cropping) return
    if (isDesktop) {
      void chooseFiles(false).then(selection => {
        if (Array.isArray(selection)) {
          if (selection.length && pages.length) void openSelection(selection)
          else if (selection.length) importFiles(selection, 0)
        } else browse(selection)
      }).catch(() => toast('Datei oder Ordner konnte nicht geöffnet werden.'))
      return
    }
    insertAt.current = null
    fileInput.current!.accept = [ACCEPT, ...Object.keys(previewTypes).map(ext => '.'+ext)].join(',')
    fileInput.current!.click()
  }

  const openFiles = (at = lastSelectedIndex()) => {
    if (isDesktop) {
      void chooseFiles(!!pages.length).then((selection) => {
        if (Array.isArray(selection)) importFiles(selection, at)
        else browse(selection)
      }).catch(() => toast('Die Auswahl konnte nicht geöffnet werden. Bitte prüfe die Zugriffsrechte.'))
      return
    }
    insertAt.current = at
    fileInput.current!.accept = ACCEPT
    fileInput.current!.click()
  }

  const insertBlank = (at = lastSelectedIndex()) => {
    // A picture's size makes a poor sheet; beside one, a blank page is A4.
    const near = pages[at - 1] ?? pages[at]
    const ref = near && state.sources[near.sourceId].kind !== 'image' ? near : undefined
    const size = ref ? state.sources[ref.sourceId].pages[ref.index] : A4
    setSession(null)
    setPersisting(true)
    dispatch({ type: 'import', sources: [blankSource(ref ? displayedSize(size, ref) : A4)], before: pages[at]?.id ?? null })
  }

  const exportPdf = async (list: Page[], suffix = '', { compress = false, withoutJbig2 = false } = {}, request?: ExportRequest) => {
    if (list.length === 0 || task) return
    const plan: ExportRequest = request ?? { format: 'pdf', numbers: list.map((_, i) => i + 1), compress }
    const output = plan.numbers.map((n) => list[n - 1])
    if (list.some((p) => state.sources[p.sourceId].signed) &&
        (plan.format !== 'pdf' || plan.compress || plan.password || withoutJbig2 || !originalPdf(output, state.sources, state.fields)) &&
        !window.confirm('Dieser Export übernimmt bisherige digitale Signaturen nicht. Kopie trotzdem erstellen?')) return
    const invoiceCopy = containsInvoice(output, state.sources)
    const unchangedInvoice = invoiceCopy && !redacted && !plan.compress && !plan.password && !withoutJbig2 &&
      plan.format === 'pdf' && originalInvoice(output, state.sources, state.fields)
    if (!request && !withoutJbig2 && invoiceCopy && !unchangedInvoice) {
      setExportMode(list === pages ? 'pdf' : 'selection')
      return
    }
    if (invoiceCopy && !unchangedInvoice && !redacted && plan.format === 'pdf') suffix += ' – ohne Rechnungs-XML'
    if (redacted) suffix += ' – geschwärzt'
    if (plan.password) suffix += ' – geschützt'
    const title = state.title.trim() || 'Unbenannt'
    let cancelled = false
    let stats: CompressStats | undefined
    const label = plan.format !== 'pdf' ? 'Seiten werden exportiert' : plan.password ? 'PDF wird geschützt' : plan.compress ? 'Kleineres PDF wird erstellt' : withoutJbig2 ? 'PDF ohne JBIG2 wird erstellt' : 'PDF wird erstellt'
    setTask({ label, progress: 0, cancel: () => (cancelled = true) })
    try {
      const { exportFiles } = await import('./pdf/files')
      const progress = (done: number, total: number) => {
        if (cancelled) throw new DOMException('Abgebrochen', 'AbortError')
        setTask((t) => t && { ...t, progress: done / total })
      }
      const result = await exportFiles(list, state.sources, title, plan, {
        fields: state.fields, ocr: state.ocr, compress: plan.compress, withoutJbig2, flatten: redacted,
        onCompressed: (s) => (stats = s),
      }, progress)
      if (cancelled || !(await download(result.bytes, title + suffix + result.suffix, result.mime))) return
      if (stats && plan.format === 'pdf') {
        const { savingsMessage } = await import('./pdf/export')
        toast(savingsMessage(result.bytes.length, stats), true)
      }
      if (reading && !unchangedInvoice && plan.keepText !== false && plan.format !== 'png') toast('Die Texterkennung läuft noch. Seiten, die sie noch nicht gelesen hat, sind im gesicherten PDF nicht durchsuchbar.', true)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        console.error(e)
        toast(e instanceof Error && e.name === 'Jbig2Error' ? 'Ein JBIG2-Bild ließ sich nicht umwandeln, das PDF wurde nicht gesichert.' : 'Der Export ist fehlgeschlagen. Es wurde keine Kopie gesichert.')
      }
    } finally {
      setTask(null)
    }
  }

  // Memoised so drawings of laid-on pages do not reload on every render.
  const placed = useMemo(() => ({ sources: state.sources, fields: state.fields }), [state.sources, state.fields])

  const combine = (list: Page[]) => dispatch({ type: 'combine', ids: list.map((p) => p.id) })

  const place = (target: string, at: Point, dragged: string, copy: boolean) =>
    dispatch({ type: 'place', ids: selection.has(dragged) ? state.selection : [dragged], target, at, copy })

  const print = () => {
    if (pages.length && pages.every((p) => state.sources[p.sourceId].kind === 'image')) setPrintOpen(true)
    else void outputPrint()
  }
  const outputPrint = async (settings?: PrintSettings, save = false, approved?: typeof proof) => {
    setProof(undefined)
    setPrintOpen(false)
    if ((!pages.length && !preview) || task || previewError) return
    // Safari prints PDFs in hidden frames unreliably; it gets the PDF in a new tab instead.
    // The tab must be opened before any await, or the popup blocker steps in.
    const tab = isSafari && !isDesktop && !save && (approved || settings) ? open('', '_blank') : null
    setTask({ label: 'Druck wird vorbereitet', progress: null })
    try {
      const bytes = approved ? approved.bytes : preview ? await (await import('./pdf/preview-print')).previewPdf(preview)
        : settings ? await (await import('./pdf/print')).printSheets(pages, state.sources, state.fields, settings) : await (await import('./pdf/export')).buildPdf(pages, state.sources, state.title || 'Unbenannt', undefined, { fields: state.fields, ocr: state.ocr })
      const title = approved?.title || preview?.name.replace(/\.[^.]+$/, '') || state.title || 'Drucklayout'
      if (!settings && !save && !approved) return setProof({bytes,title})
      if (save) return void await download(bytes, title + ' – Druck.pdf')
      if (isDesktop) {
        await printDocument(bytes, title + '.pdf')
        return
      }
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
      if (tab) {
        tab.location.href = url
        return
      }
      const frame = document.createElement('iframe')
      frame.className = 'print-frame'
      frame.src = url
      frame.onload = () => {
        try {
          frame.contentWindow!.focus()
          frame.contentWindow!.print()
        } catch {
          open(url, '_blank')
        }
        setTimeout(() => {
          frame.remove()
          URL.revokeObjectURL(url)
        }, 60_000)
      }
      document.body.append(frame)
    } catch (e) {
      console.error(e)
      tab?.close()
      toast(e instanceof Error && e.name === 'PreviewPrintError' ? e.message : 'Der Druck konnte nicht vorbereitet werden.')
    } finally {
      setTask(null)
    }
  }

  const zoomBy = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOM_STEPS.find((s) => s > scale + 0.001) : ZOOM_STEPS.findLast((s) => s < scale - 0.001)
    setZoom(next ?? (dir > 0 ? ZOOM_STEPS.at(-1)! : ZOOM_STEPS[0]))
  }

  const select = useCallback((id: string, mode: 'single' | 'toggle' | 'range') => {
    dispatch({ type: 'select', id, mode })
    setScrollRequest((n) => n + 1)
  }, [])

  const onScrolledTo = useCallback((id: string) => dispatch({ type: 'scrolledTo', id }), [])

  const restore = () => {
    if (!session) return
    dispatch({ type: 'restore', title: session.title, pages: session.pages, sources: session.sources, fields: session.fields, ocr: session.ocr })
    setSession(null)
    setPersisting(true)
  }

  const discard = () => {
    setSession(null)
    setPersisting(true)
    void clearSession().catch(() => toast('Die gespeicherte Sitzung konnte nicht gelöscht werden.'))
  }

  const changeRecovery = (enabled: boolean) => {
    localStorage.setItem('recovery', enabled ? 'on' : 'off')
    setRecovery(enabled)
    if (!enabled) {
      discard()
      if (isDesktop) void forgetRecent().catch(()=>toast('Der Verlauf konnte nicht gelöscht werden.'))
      localStorage.removeItem('reading-positions-v1')
      localStorage.removeItem(codeHintKey)
      for (const key of Object.keys(localStorage)) if (key.startsWith('epub-') || key.startsWith('text-notes-')) localStorage.removeItem(key)
    }
  }

  const beginCrop = (pageId: string, ids: string[]) => {
    dispatch({ type: 'scrolledTo', id: pageId })
    setCropping({ pageId, ids })
    setScrollRequest((n) => n + 1)
  }

  const endCrop = () => {
    if (cropping) dispatch({ type: 'scrolledTo', id: cropping.pageId })
    setCropping(null)
    setScrollRequest((n) => n + 1)
  }

  const applyCrop = (crop: Rect | null, all: boolean) => {
    if (cropping) dispatch({ type: 'crop', pageId: cropping.pageId, crop, also: all ? cropping.ids : [] })
    endCrop()
  }

  // The page the menu was opened on, or else the one being read; the other selected pages can share the crop.
  const startCrop = (on?: string) => {
    const id = [on, state.current].find((p) => p && selection.has(p)) ?? state.selection[0]
    if (id) beginCrop(id, state.selection)
  }

  useEffect(() => {
    if (areaPage && (cropping || focus || tool !== 'select' || !pages.some((p) => p.id === areaPage))) setAreaPage(undefined)
    if (cropping && !pages.some((p) => p.id === cropping.pageId)) setCropping(null)
  }, [cropping, pages, areaPage, tool, focus])

  const selectedAnnotation = state.markup ? findAnnotation(pages, state.markup) : undefined
  const selectedKind = !selectedAnnotation || selectedAnnotation.type === 'page' || selectedAnnotation.type === 'image'
    ? null
    : selectedAnnotation.type === 'redact' ? 'redact'
    : selectedAnnotation.type === 'highlight'
      ? 'highlight'
      : selectedAnnotation.type === 'text'
        ? 'text'
        : 'shape'

  const updateSelected = (fn: (a: Annotation) => Annotation) => {
    if (!state.markup || !selectedAnnotation) return
    const next = fn(selectedAnnotation)
    if (next !== selectedAnnotation) dispatch({ type: 'updateAnnotation', pageId: state.markup.pageId, annotation: next })
  }

  const changeStyle = (patch: Partial<MarkupStyle>) => {
    setStyle((s) => ({ ...s, ...patch }))
    updateSelected((a) => {
      if (a.type === 'page' || a.type === 'image' || a.type === 'redact') return a
      if (patch.color && a.type !== 'highlight') return { ...a, color: patch.color }
      if (patch.width && 'width' in a && a.type !== 'ink') return { ...a, width: patch.width }
      if (patch.size && a.type === 'text') return { ...a, size: patch.size }
      return a
    })
  }

  const changeHighlightColor = (color: string) => {
    setHighlightColor(color)
    updateSelected((a) => (a.type === 'highlight' ? { ...a, color } : a))
  }

  const chooseTool = (t: Tool) => {
    setTool(t)
    if (t === 'highlight') setHighlightRequest((n) => n + 1)
    if (t !== 'select') dispatch({ type: 'selectAnnotation', target: null })
  }

  // Closing the markup bar returns to plain text selection.
  useEffect(() => {
    if (!markupOpen) setTool('select')
  }, [markupOpen])

  const markup: Markup = {
    tool,
    highlightRequest,
    style,
    highlightColor,
    selected: state.markup,
    signature,
    onSelect: (target) => {
      if (target || state.markup) dispatch({ type: 'selectAnnotation', target })
    },
    onMark: (marks, note) => {
      dispatch({ type: 'markSelection', marks })
      if (note) {
        const [pageId, [mark]] = [...marks][0]
        setEditNote({ pageId, id: mark.id })
        setInvoiceOpen(false)
        setHighlightsOpen(true)
      }
    },
    onAdd: (pageId, annotation) => {
      // Like Preview: after placing a shape you are back to editing it; drawing and highlighting continue.
      const keep = tool === 'ink' || tool === 'nib' || tool === 'redact' || tool === 'highlight'
      dispatch({ type: 'annotate', pageId, annotation, select: !keep })
      if (!keep) setTool('select')
    },
    onUpdate: (pageId, annotation) => dispatch({ type: 'updateAnnotation', pageId, annotation }),
    onRemove: (pageId, id) => dispatch({ type: 'removeAnnotation', pageId, id }),
  }

  const has = selection.size > 0
  const count = selection.size
  const pageWord = count === 1 ? 'Seite' : `${count} Seiten`

  /** One page: alone, so it can be resized, or with the next. Several: those, named, in the order of the list. */
  const combineItems = (): MenuItem[] => {
    if (count !== 1) {
      return [{ label: `${pageNumbers(selectedPages.map((p) => pages.indexOf(p) + 1))} auf ein A4-Blatt legen`, icon: 'combine', disabled: count < 2, run: () => combine(selectedPages) }]
    }
    const [page] = selectedPages
    const next = pages[pages.indexOf(page) + 1]
    return [
      { label: 'Auf ein A4-Blatt legen', icon: 'combine', disabled: state.sources[page.sourceId].kind === 'blank', run: () => combine([page]) },
      { label: 'Mit nächster Seite auf ein A4-Blatt legen', icon: 'combine', disabled: !next, run: () => next && combine([page, next]) },
    ]
  }

  const pageMenu = (): MenuItem[] => [
    { label: 'Nach links drehen', icon: 'rotateLeft', shortcut: shortcutLabel(bindings.left), disabled: !has, run: () => dispatch({ type: 'rotate', delta: -90 }) },
    { label: 'Nach rechts drehen', icon: 'rotateRight', shortcut: shortcutLabel(bindings.right), disabled: !has, run: () => dispatch({ type: 'rotate', delta: 90 }) },
    { label: 'Duplizieren', icon: 'duplicate', shortcut: shortcutLabel(bindings.duplicate), disabled: !has, run: () => dispatch({ type: 'duplicate' }) },
    { label: 'Text erkennen …', icon: 'scanText', disabled: !has || reading, run: () => recognise(selectedPages) },
    { label: 'Beschneiden …', icon: 'crop', shortcut: shortcutLabel(bindings.crop), disabled: !has, run: () => startCrop(menu?.kind === 'page' ? (menu.from ?? menu.on) : undefined) },
    ...combineItems(),
    'separator',
    { label: 'Dateien danach einfügen …', icon: 'file', run: () => openFiles() },
    { label: 'Leere Seite danach einfügen', icon: 'blank', run: () => insertBlank() },
    'separator',
    { label: `${pageWord} als PDF sichern …`, icon: 'export', disabled: !has, run: () => exportPdf(selectedPages, count === 1 ? ` – Seite ${pages.indexOf(selectedPages[0]) + 1}` : ' – Auswahl') },
    'separator',
    { label: `${pageWord} löschen`, icon: 'trash', shortcut: '⌫', disabled: !has, danger: true, run: () => dispatch({ type: 'remove' }) },
  ]

  const onThumbContextMenu = (e: MouseEvent, id: string) => {
    e.preventDefault()
    if (!selection.has(id)) dispatch({ type: 'select', id, mode: 'single' })
    setMenu({ x: e.clientX, y: e.clientY, kind: 'page', on: id })
  }

  const gapMenu = (at: number): MenuItem[] => [
    { label: 'Dateien hier einfügen …', icon: 'file', run: () => openFiles(at) },
    { label: 'Leere Seite hier einfügen', icon: 'blank', run: () => insertBlank(at) },
  ]

  // Buttons on a page act on that page alone: after inserting files all added pages are selected,
  // and rotating one page must not turn all of them. "Mehr" works on the selection like the context menu.
  const onHoveredPage = (id: string, action: Action) => {
    dispatch({ type: 'select', id, mode: 'single' })
    dispatch(action)
  }

  const below = (r: DOMRect) => ({ x: r.left, y: r.bottom + 6 })
  // Right-aligned under a toolbar button; menus are 250px wide.
  const openDocumentMenu = (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setMenu({ x: r.right - 250, y: r.bottom + 6, kind: compact ? 'more' : 'document' })
  }

  const pageActions: PageActions = {
    mod: MOD,
    pinned: menu?.kind === 'gap' ? { gap: menu.at } : menu?.kind === 'page' && menu.from ? { page: menu.from } : null,
    onRotate: (id, delta) => onHoveredPage(id, { type: 'rotate', delta }),
    onRemove: (id) => onHoveredPage(id, { type: 'remove' }),
    onMore: (id, anchor) => {
      if (!selection.has(id)) dispatch({ type: 'select', id, mode: 'single' })
      // Beside the button, so the menu does not cover the actions below it.
      setMenu({ x: anchor.right + 6, y: anchor.top, kind: 'page', from: id })
    },
    onGap: (at, anchor) => setMenu({ ...below(anchor), kind: 'gap', at }),
  }

  const openAttachment = (file:File) => {
    const next = makeFolder('Anhang',[{name:file.name,load:async()=>file}])
    if (folder && preview && next) void showEntry({...next,parentMail:{folder,file:preview}}, file)
  }

  const closeDocument = (home=false) => {
    if (!home && folder?.parentMail) {
      if (recoverable && !window.confirm('Änderungen an diesem Anhang verwerfen?')) return
      void showEntry(folder.parentMail.folder,folder.parentMail.file,true)
      return
    }
    const draft = drafts.current.keys().next().value
    if (draft && folder) {
      if (edited.has(folder.current) && !window.confirm('Änderungen an dieser Datei verwerfen?')) return
      // Retain every other draft while closing just this file.
      void showEntry({ ...folder, current: draft, imagesOnly: false }, undefined, true)
      return
    }
    setAreaPage(undefined)
    paused.current = false
    setFolder(undefined)
    setPreview(undefined)
    setFocus(false)
    stop()
    if (!recoverable) return dispatch({ type: 'switchDocument', document: initialState })
    dispatch({ type: 'selectAll' })
    dispatch({ type: 'remove' })
  }

  // Only offered when the pages hold JBIG2 scans; `symbols` asks first (see Jbig2Dialog).
  const jbig2Kinds = new Set(pages.map((p) => state.sources[p.sourceId].jbig2))
  const jbig2 = jbig2Kinds.has('symbols') ? 'symbols' : jbig2Kinds.has('lossless') ? 'lossless' : null
  const saveWithoutJbig2 = () => exportPdf(pages, ' – ohne JBIG2', { withoutJbig2: true })

  const compatibility: MenuItem[] = jbig2 && !redacted ? [{ label: 'Ohne JBIG2 sichern …', icon: 'withoutJbig2' as const, run: () => (jbig2 === 'symbols' ? setJbig2Warning(true) : saveWithoutJbig2()) }] : []

  const openMenu = (): MenuItem[] => [
    { label: 'Datei öffnen …', icon: 'file', shortcut: `${MOD}O`, run: () => openFiles(0) },
    { label: 'Ordner öffnen …', icon: 'open', run: openFolder },
  ]
  const zoomMenu = (): MenuItem[] => [
    { label: 'Ganze Seite', icon: 'fitPage', run: () => setZoom('page') },
    { label: 'An Breite anpassen', icon: 'fitWidth', run: () => setZoom('fit') },
    { label: 'Originalgröße', shortcut: shortcutLabel(bindings.actual), run: () => setZoom(1) },
    'separator',
    { label: 'Vergrößern', icon: 'zoomIn', shortcut: `${MOD}+`, run: () => zoomBy(1) },
    { label: 'Verkleinern', icon: 'zoomOut', shortcut: `${MOD}−`, run: () => zoomBy(-1) },
  ]
  const copyImage = async (page: Page, area?: Rect) => {
    try {
      const png = pagePng(page, state.sources, state.fields, area)
      if (isDesktop && navigator.platform.startsWith('Mac')) {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('copy_png', new Uint8Array(await (await png).arrayBuffer()))
      } else {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      }
      setAreaPage(undefined)
      toast(area ? 'Bereich kopiert.' : 'Bild kopiert.', true)
    } catch { toast('Das Bild konnte nicht in die Zwischenablage kopiert werden.') }
  }
  // macOS can send Edit > Copy without a corresponding keydown in the web view.
  useEffect(() => {
    const copy = (event: ClipboardEvent) => {
      if (!areaPage || document.querySelector('dialog[open]') || (event.target as Element)?.closest?.('input,textarea,[contenteditable]')) return
      const button = document.querySelector<HTMLButtonElement>('.area-frame button')
      if (button) { event.preventDefault(); button.click() }
    }
    document.addEventListener('copy',copy)
    return () => document.removeEventListener('copy',copy)
  }, [areaPage])
  const startArea = () => {
    if (!state.current) return
    const page = document.querySelectorAll('.viewer-page')[currentIndex]
    if (page && page.getBoundingClientRect().bottom < 100) page.scrollIntoView({ block: 'center' })
    setTool('select')
    setAreaPage(state.current)
    if (compact) setSidebarOpen(false)
    getSelection()?.removeAllRanges()
  }
  const trashFile = async (entry: FolderEntry) => {
    if (!folder || !entry.path || task || cropping || switching.current) return
    if (edited.has(entry)) return toast('Die Datei hat einen Entwurf. Sichere und schließe ihn zuerst.')
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      if (!await invoke<boolean>('trash_file', { path: entry.path })) return
      const entries = folder.entries.filter((item) => item !== entry)
      if (entry !== folder.current) setFolder({ ...folder, entries })
      else if (!entries.length) closeDocument()
      else {
        const index = files.indexOf(entry)
        const current = files[index + 1] ?? files[index - 1] ?? entries[0]
        await showEntry({ ...folder, entries, current, imagesOnly: folder.imagesOnly && files.length > 1 })
      }
      toast('„' + entry.name + '“ wurde in den Papierkorb verschoben.', true)
    } catch { toast('Die Datei konnte nicht in den Papierkorb verschoben werden.') }
  }
  const fileActions = (entry?: FolderEntry, context = false): MenuItem[] => {
    if (!entry || !folder || quick) return []
    const copy = (s: string) => void navigator.clipboard.writeText(s).then(() => toast('Kopiert.',true)).catch(() => toast('Kopieren fehlgeschlagen.'))
    const items: MenuItem[] = []
    if (context && entry !== folder.current) items.push({ label:'Anzeigen', icon:'open', run:() => void showEntry({...folder,current:entry}) })
    if (context && entry === folder.current) items.push({ label:'Drucken …', icon:'print', run:print })
    if (entry.path) items.push({ label: navigator.platform.startsWith('Mac') ? 'Im Finder zeigen' : 'Im Ordner zeigen', icon:'open', run: () =>
      void import('@tauri-apps/plugin-opener').then(m => m.revealItemInDir(entry.path!)).catch(() => toast('Ordner konnte nicht geöffnet werden.')) })
    items.push({ label:'Dateinamen kopieren', icon:'duplicate', run:() => copy(entry.name) })
    if (entry.path) items.push({ label:'Pfad kopieren', icon:'duplicate', run:() => copy(entry.path!) })
    if (entry.path) items.push('separator', { label: 'Datei in den Papierkorb …', icon: 'trash', disabled: !!task || !!cropping || edited.has(entry), danger: true, run: () => void trashFile(entry) })
    return items
  }
  const toggleHighlights = () => {
    setEditNote(null)
    setInvoiceOpen(false)
    setHighlightsOpen((o) => !o)
  }
  const documentActions = (): MenuItem[] => [
    { label:'Von Anfang an präsentieren', icon:'fitPage', shortcut:shortcutLabel(bindings.present), run:()=>setPresenting(0) },
    { label: 'Markierungen und Notizen', icon: 'marker', run: toggleHighlights },
    { label: 'Drucklayout …', icon: 'print', run: () => setPrintOpen(true) },
    { label: 'Digitale Signaturen …', icon: 'signature', run: () => setCertificateOpen(true) },
    { label: source?.kind === 'image' ? 'Bild kopieren' : 'Seite als Bild kopieren', icon: 'duplicate', shortcut: MOD + 'C', run: () => void copyImage(pages[currentIndex]) },
    { label: 'Bereich kopieren …', icon: 'crop', shortcut: shortcutLabel(bindings.area), run: startArea },
    'separator',
  ]
  const documentMenu = (): MenuItem[] => [
    ...documentActions(),
    { label: 'Fokusansicht', shortcut: 'Leertaste', icon: 'fitPage', run: () => setFocus(true) },
    { label: 'Drucken …', icon: 'print', shortcut: `${MOD}P`, run: print },
    'separator',
    { label: combinedPicker ? 'Datei oder Ordner öffnen …' : 'Datei öffnen …', icon: 'open', shortcut: `${MOD}O`, run: openNew },
    ...(!combinedPicker ? [{ label: 'Ordner öffnen …', icon: 'open' as const, run: openFolder }] : []),
    { label: 'Dateien einfügen …', icon: 'file', run: () => openFiles() },
    { label: 'Leere Seite einfügen', icon: 'blank', run: () => insertBlank() },
    'separator',
    { label: 'Text erkennen …', icon: 'scanText', disabled: !pages.length || reading, run: () => recognise(pages) },
    'separator',
    ...compatibility,
    ...fileActions(folder?.current),
    { label: 'Dokument schließen', icon: 'closeDocument', disabled: !pages.length, run: closeDocument },
    'separator',
    { label: 'Tastenkürzel …', shortcut: shortcutLabel(bindings.settings), run: () => setSettingsOpen(true) },
    { label: 'Über Vorschau und Datenschutz …', icon: 'info', run: () => setAbout(true) },
  ]

  /**
   * Touch layout outside selection mode: the selection is not visible there, so page actions
   * apply to the page on screen. Otherwise "Delete" right after an import would remove every imported page.
   */
  const onVisiblePage = (action: Action) => {
    if (!state.current) return
    dispatch({ type: 'select', id: state.current, mode: 'single' })
    dispatch(action)
  }

  /** Less frequent actions behind "Mehr" in the touch layout. */
  const moreMenu = (): MenuItem[] => [
    ...documentActions(),
    ...(smallFolder ? [
      { label: 'Im Dokument suchen', icon: 'search' as const, run: () => setSearchOpen(true) },
      'separator' as const,
    ] : []),
    { label: 'Widerrufen', icon: 'undo', disabled: !canUndo, run: () => dispatch({ type: 'undo' }) },
    { label: 'Wiederholen', icon: 'redo', disabled: !canRedo, run: () => dispatch({ type: 'redo' }) },
    'separator',
    { label: 'Dateien einfügen …', icon: 'plus', run: () => openFiles() },
    { label: 'Nach rechts drehen', icon: 'rotateRight', disabled: !state.current, run: () => onVisiblePage({ type: 'rotate', delta: 90 }) },
    { label: 'Nach links drehen', icon: 'rotateLeft', disabled: !state.current, run: () => onVisiblePage({ type: 'rotate', delta: -90 }) },
    { label: 'Duplizieren', icon: 'duplicate', disabled: !state.current, run: () => onVisiblePage({ type: 'duplicate' }) },
    { label: 'Text erkennen …', icon: 'scanText', disabled: !state.current || reading, run: () => recognise(pages.filter((p) => p.id === state.current)) },
    { label: 'Beschneiden …', icon: 'crop', disabled: !state.current, run: () => state.current && beginCrop(state.current, [state.current]) },
    { label: 'Leere Seite danach einfügen', icon: 'blank', run: () => insertBlank(currentIndex + 1) },
    { label: 'Seite löschen', icon: 'trash', danger: true, run: () => onVisiblePage({ type: 'remove' }) },
    'separator',
    { label: 'Vergrößern', icon: 'zoomIn', run: () => zoomBy(1) },
    { label: 'Verkleinern', icon: 'zoomOut', run: () => zoomBy(-1) },
    { label: 'Ganze Seite', icon: 'fitPage', disabled: zoom === 'page', run: () => setZoom('page') },
    { label: 'An Breite anpassen', icon: 'fitWidth', disabled: zoom === 'fit', run: () => setZoom('fit') },
    'separator',
    { label: 'Drucken …', icon: 'print', run: print },
    ...compatibility,
    ...fileActions(folder?.current),
    { label: 'Dokument schließen', icon: 'closeDocument', run: closeDocument },
    'separator',
    { label: 'Tastenkürzel …', shortcut: shortcutLabel(bindings.settings), run: () => setSettingsOpen(true) },
    { label: 'Über und Datenschutz', icon: 'info', run: () => setAbout(true) },
  ]

  // Global shortcuts. Re-bound every render so handlers see current state.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || (e.key==='Escape' && document.querySelector(':popover-open'))) return
      const t = e.target as HTMLElement
      const mod = e.metaKey || e.ctrlKey
      // Leave editing keys like Backspace and ⌘A to text fields.
      const fieldShortcut = !t.closest?.('.ann-text-editor') && mod && ['s', 'p', 'o', 'f'].includes(e.key.toLowerCase())
      if ((t.closest?.('input, textarea, select, [contenteditable]') && !fieldShortcut) || menu) return
      const key = e.key.toLowerCase()
      const run = (fn: () => void) => {
        e.preventDefault()
        fn()
      }
      if (!quick && !focus && !cropping && !e.defaultPrevented && !e.isComposing && !t.closest?.('input, textarea, select, [contenteditable]')) {
        const combo = chord(e)
        const command = combo && commandIds.find((id) => bindings[id] === combo)
        if (command && (pages.length || ['settings','sidebar','close','blank'].includes(command))) {
          return run(() => { if (!e.repeat) nativeCommand.current(command) })
        }
      }
      if (areaPage && key === 'escape') return run(() => setAreaPage(undefined))
      if (mod && !e.shiftKey && key === 'c' && pages.length && !cropping && !t.closest?.('input, textarea, [contenteditable]')) {
        if (areaPage) return run(() => document.querySelector<HTMLButtonElement>('.area-frame button')?.click())
        if (!getSelection()?.toString()) return run(() => void copyImage(pages[currentIndex]))
      }
      if (!mod && !e.altKey && !e.shiftKey && !e.defaultPrevented && !cropping) {
        if (quick && (key === 'escape' || key === ' ')) return run(() => { if (!e.repeat) void dismissPreview() })
        if (focus && key === 'escape') return run(() => setFocus(false))
        if (compact && sidebarOpen && folder && key === 'escape') return run(() => setSidebarOpen(false))
        if (files.length > 1 && !document.fullscreenElement && !t.closest?.('.sidebar:not(.file-sidebar)') && (key === 'arrowleft' || key === 'arrowright')) {
          return run(() => step(key === 'arrowright' ? 1 : -1))
        }
        if (key === ' ' && (preview || pages.length) && !t.closest?.('button, audio, video, a, [role=button]')) {
          return run(() => { if (!e.repeat) setFocus(!focus) })
        }
      }
      if (quick || focus || (t.closest?.('.file-sidebar') && !mod)) return
      if (preview) {
        if (mod && key === 'p') return run(print)
        if (mod && key === 's') return run(() => void outputPrint(undefined, true))
        if (mod && key === 'o') return run(openNew)
        if (key === 'escape') return run(closeDocument)
        return
      }
      // While cropping, Return and Escape belong to the crop bar and page shortcuts must not change the pages.
      if (cropping && !(mod && ['+', '=', '-', '0'].includes(key))) return
      if (e.key === 'Escape' && state.markup) return run(() => dispatch({ type: 'selectAnnotation', target: null }))
      if (e.key === 'Escape' && tool !== 'select') return run(() => setTool('select'))
      if (!mod && (e.key === 'Backspace' || e.key === 'Delete') && state.markup) {
        const target = state.markup
        return run(() => dispatch({ type: 'removeAnnotation', pageId: target.pageId, id: target.id }))
      }
      if (mod && key === 'f') return run(() => searchOpen ? searchInput.current?.select() : setSearchOpen(true))
      if (mod && key === 'g') return run(() => jump(e.shiftKey ? -1 : 1))
      if (mod && key === 'z') return run(() => dispatch({ type: e.shiftKey ? 'redo' : 'undo' }))
      if (mod && key === 'y') return run(() => dispatch({ type: 'redo' }))
      if (mod && key === 'o') return run(openNew)
      if (mod && e.shiftKey && key === 's' && pages.length && !task) return run(() => setExportMode('pdf'))
      if (mod && key === 's') return run(() => exportPdf(pages))
      if (mod && key === 'p') return run(print)
      if (mod && key === 'a') return run(() => dispatch({ type: 'selectAll' }))
      if (mod && (key === '+' || key === '=')) return run(() => zoomBy(1))
      if (mod && key === '-') return run(() => zoomBy(-1))
      if (!mod && (e.key === 'Backspace' || e.key === 'Delete') && has) return run(() => dispatch({ type: 'remove' }))
    }
    // Native media controls consume arrow keys before the event bubbles.
    const mediaKey = (e: globalThis.KeyboardEvent) => {
      if (!preview || document.querySelector('dialog[open]') || menu) return
      const player = document.querySelector<HTMLMediaElement>('.media-preview > video, .media-preview > audio')
      if (!player || (e.target as HTMLElement)?.closest?.('textarea,select,input:not([type=range]),[contenteditable]')) return
      if (!(quick && e.key === ' ')) handleMediaKey(player,e)
      if (e.defaultPrevented) return
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target instanceof HTMLMediaElement) {
        onKey(e)
        if (e.defaultPrevented) e.stopPropagation()
      }
    }
    addEventListener('keydown', mediaKey, true)
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', mediaKey, true)
      removeEventListener('keydown', onKey)
    }
  })

  const onSidebarKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      dispatch({ type: 'step', delta: e.key === 'Home' ? -Infinity : Infinity, extend: e.shiftKey })
      setScrollRequest((n) => n + 1)
    } else if (step && e.altKey) {
      e.preventDefault()
      dispatch({ type: 'nudge', delta: step })
    } else if (step) {
      e.preventDefault()
      dispatch({ type: 'step', delta: step, extend: e.shiftKey })
      setScrollRequest((n) => n + 1)
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      const el = document.querySelector(`[data-id="${state.current}"]`)?.getBoundingClientRect()
      if (el) setMenu({ x: el.right - 20, y: el.top + 20, kind: 'page' })
    }
  }

  const takeTransfer = (data: DataTransfer) => {
    if (quick || focus || cropping || task || document.querySelector('dialog[open]')) return false
    const files = Array.from(data.files).map(f => {
      if (fileType(f.name) || !f.type.startsWith('image/')) return f
      return new File([f], 'Eingefügt.' + f.type.split('/')[1], { type: f.type })
    })
    if (files.length) {
      importFiles(files, pages.length)
      return true
    }
    const text = data.getData('text/markdown') || data.getData('text/plain')
    if (!text.trim()) return false
    const format = data.types.includes('text/markdown') ? 'md' : detectFormat(text)
    void openSelection([snippet(text, format)])
    return true
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !e.clipboardData || (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return
      if (takeTransfer(e.clipboardData)) e.preventDefault()
    }
    addEventListener('paste', paste)
    return () => removeEventListener('paste', paste)
  })

  // Files dropped anywhere outside the sidebar are appended.
  const isFileDrag = (e: DragEvent) => !e.dataTransfer.types.includes(PAGES_MIME) &&
    (e.dataTransfer.types.includes('Files') || (!e.target || !(e.target as HTMLElement).closest?.('input,textarea,[contenteditable]')) &&
      e.dataTransfer.types.some(type => type === 'text/plain' || type === 'text/markdown'))
  const dropHandlers = {
    onDragOver: (e: DragEvent) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDropping(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false)
    },
    onDrop: (e: DragEvent) => {
      if (!isFileDrag(e)) return
      e.preventDefault()
      setDropping(false)
      takeTransfer(e.dataTransfer)
    },
  }

  useEffect(() => {
    // Stops the browser from navigating to a file dropped on an inactive area.
    const block = (e: globalThis.DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault()
    addEventListener('dragover', block)
    addEventListener('drop', block)
    return () => {
      removeEventListener('dragover', block)
      removeEventListener('drop', block)
    }
  }, [])

  // The native menu stays installed while the current document and selection change.
  const nativeCommand = useRef<(id: string) => void>(() => {})
  nativeCommand.current = (id) => {
    if (document.querySelector('dialog[open]') || cropping || task) return
    setMenu(null)
    if (quick || focus) return
    if (id === 'close' && preview) return closeDocument()
    if (id === 'settings') return setSettingsOpen(true)
    if (id === 'about' || id === 'help') return setAbout(true)
    if (id === 'open') return openNew()
    if (id === 'insert' && pages.length) return openFiles()
    if (id === 'sidebar' && preview && folder) return setSidebarOpen((o) => !o)
    if (preview && id === 'print') return print()
    if (preview && id === 'save') return void outputPrint(undefined, true)
    if (preview) return
    if (id === 'blank') return insertBlank()
    if (!pages.length) return
    switch (id) {
      case 'save': return void exportPdf(pages)
      case 'export': return setExportMode('pdf')
      case 'split':
      case 'protect': return setExportMode(id)
      case 'print': return void print()
      case 'close': return closeDocument()
      case 'find': return searchOpen ? searchInput.current?.select() : setSearchOpen(true)
      case 'sidebar': return setSidebarOpen((o) => !o)
      case 'markup': return setMarkupOpen((o) => !o)
      case 'present': return setPresenting(0)
      case 'presentHere': return setPresenting(Math.max(0,currentIndex))
      case 'actual': return setZoom(1)
      case 'page':
      case 'fit': return setZoom(id)
      case 'left':
      case 'right': return dispatch({ type: 'rotate', delta: id === 'left' ? -90 : 90 })
      case 'crop': return startCrop()
      case 'ocr': return void recognise(pages)
      case 'layout': return setPrintOpen(true)
      case 'area': return startArea()
      case 'notes': return toggleHighlights()
      case 'certificate': return setCertificateOpen(true)
      case 'duplicate': return dispatch({ type: 'duplicate' })
      case 'signature': return setSignatureDialog(true)
      case 'note': {
        const action = document.querySelector<HTMLButtonElement>('.selection-actions [data-note]')
        if (action) action.click()
        else if (state.markup && selectedAnnotation?.type === 'highlight') {
          setInvoiceOpen(false)
          setHighlightsOpen(true)
          setEditNote(state.markup)
        } else toast('Wähle zuerst Text oder eine Hervorhebung aus.', true)
        return
      }
      case 'select': case 'highlight': case 'ink': case 'nib': case 'text': case 'rect':
      case 'ellipse': case 'line': case 'arrow': case 'redact':
        setMarkupOpen(true)
        if (compact) setSidebarOpen(false)
        chooseTool(id)
    }
  }

  const importRef = useRef(importFiles)
  importRef.current = importFiles
  useEffect(() => {
    if (!isDesktop) return
    let live = true
    const take = async () => {
      if (!live) return
      const files = await takeOpenedFiles()
      if (live && files.length) importRef.current(files, pagesRef.current.length, true)
    }
    const files = onFilesOpened(take)
    void files.then(take)
    const commands = import('@tauri-apps/api/event').then(({ listen }) =>
      listen<string>('document-command', ({ payload }) => nativeCommand.current(payload)),
    )
    return () => {
      live = false
      void files.then((unlisten) => unlisten())
      void commands.then((unlisten) => unlisten())
    }
  }, [])

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = sidebarWidth
    const move = (ev: PointerEvent) => setSidebarWidth(Math.min(420, Math.max(165, startW + ev.clientX - startX)))
    const up = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      document.body.classList.remove('is-resizing')
    }
    document.body.classList.add('is-resizing')
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  useEffect(() => { if (!quick) localStorage.setItem('sidebarWidth', String(sidebarWidth)) }, [quick, sidebarWidth])

  // The page overview covers the document on phones, so it starts closed there.
  useEffect(() => setSidebarOpen(!compact), [compact])
  useEffect(() => {
    if (!sidebarOpen) setSelecting(false)
  }, [sidebarOpen])

  const empty = pages.length === 0
  const start = empty && !preview && !quick && !focus
  useEffect(() => {
    if (empty && !preview) setFocus(false)
    if (!empty || preview || !folder || !drafts.current.size) return
    const draft = drafts.current.keys().next().value
    if (draft) void showEntry({ ...folder, current: draft, imagesOnly: false }, undefined, true)
    // Only the transition to zero pages should return to a pending draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty, preview])
  useEffect(() => {
    if (!empty) return
    setBookmarksOpen(false)
    setInvoiceOpen(false)
    setQuery('')
    setSearchOpen(false)
    setMarkupOpen(false)
    setTool('select')
    setExportMode(null)
    setZoom('fit')
  }, [empty, compact])
  const canUndo = state.history.past.length > 0
  const canRedo = state.history.future.length > 0
  const currentIndex = pages.findIndex((p) => p.id === state.current)

  const source = state.sources[pages[currentIndex]?.sourceId]
  const codeHints = useMemo(()=>({
    file:preview ? JSON.stringify([preview.name,preview.size]) : '',
    remember:recovery && !quick,
  }),[preview,recovery,quick])
  const invoice = preview ? xmlInvoice : !redacted && source?.invoice
  useEffect(() => {
    setInvoiceOpen(!preview && !!invoice && invoice.kind === 'invoice' && !invoiceCompact && !quick)
  }, [invoice, invoiceCompact, quick, preview])
  const hasInvoice = useMemo(() => containsInvoice(pages, state.sources), [pages, state.sources])

  const searchField = (
    <div className={`search${q ? ' is-active' : ''}`}>
      <Icon name="search" width={15} />
      <input
        ref={searchInput}
        type="search"
        enterKeyHint="search"
        placeholder="Suchen"
        aria-label={`Im Dokument suchen (${MOD}F)`}
        value={query}
        autoFocus
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            jump(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            setQuery('')
            setSearchOpen(false)
            e.currentTarget.blur()
          }
        }}
      />
      {q ? (
        <span className="search-count" aria-live="polite">
          {hitOrder.length === 0
            ? hits.done && hits.query === q ? 'Keine Treffer' : '…'
            : `${activeIndex + 1 || '–'} / ${hitOrder.length}${hits.done ? '' : '+'}`}
        </span>
      ) : null}
      {q && hits.done && hits.query === q && hits.scans.length && !reading ? (
        <button
          className="search-scan"
          title={`${hits.scans.length === 1 ? 'Eine Seite ist ein Scan' : `${hits.scans.length} Seiten sind Scans`} ohne Text – Text erkennen …`}
          aria-label="Text auf Scans ohne Text erkennen"
          onClick={() => recognise(pages.filter((p) => hits.scans.includes(p.id)))}
        >
          <Icon name="scanText" width={15} />
        </button>
      ) : null}
    </div>
  )

  const statusOf = (t: Task) => (
    <div className="task" role="status">
      <span className="task-label">{t.label}</span>
      <span className="task-bar">
        <span style={t.progress === null ? undefined : { width: `${t.progress * 100}%` }} className={t.progress === null ? 'is-indeterminate' : ''} />
      </span>
      {t.cancel ? <button className="task-cancel" onClick={t.cancel}>Abbrechen</button> : null}
    </div>
  )
  const taskStatus = (
    <>
      {task ? statusOf(task) : null}
      {readStatus ? statusOf(readStatus) : null}
    </>
  )

  const markupBar = (
    <MarkupBar
      bindings={bindings}
      compact={compact}
      onDone={() => setMarkupOpen(false)}
      tool={tool}
      style={style}
      highlightColor={highlightColor}
      selectedKind={selectedKind}
      signatures={signatures}
      signature={signature}
      onTool={chooseTool}
      onStyle={changeStyle}
      onHighlightColor={changeHighlightColor}
      onSignature={(s) => {
        setSignature(s)
        chooseTool('signature')
      }}
      onNewSignature={() => setSignatureDialog(true)}
      onImportSignatures={() => signatureInput.current!.click()}
      onExportSignatures={() => download(new TextEncoder().encode(exportSignatures(signatures)), 'Unterschriften.json', 'application/json')}
      onDeleteSignature={(id) => {
        setSignatures((all) => all.filter((s) => s.id !== id))
        if (signature?.id === id) {
          setSignature(null)
          if (tool === 'signature') setTool('select')
        }
      }}
    />
  )

  const previewOnly = quick || !!preview || focus
  const browsing = folder && folder.entries.length > 1 && !focus && !start
  const smallFolder = narrow && browsing
  const filesOpen = browsing && !quick && sidebarOpen && sideMode === 'files'
  const pagesOpen = !focus && !quick && sidebarOpen && !filesOpen
  const pageLabel = source?.slideFormat ? `Folie ${currentIndex+1} von ${pages.length}` : pages.length === 1 && source?.kind === 'image' ? source.name.split('.').at(-1)?.toUpperCase() :
    count > 1 && (!compact || selecting) ? `${count} von ${pages.length} Seiten ausgewählt` : `Seite ${currentIndex + 1} von ${pages.length}`
  const titleInput = (
    <input
      className="title-input"
      value={state.title}
      title={folder?.current.name ?? state.title}
      placeholder="Unbenannt"
      aria-label="Dokumentname"
      size={Math.max(12, state.title.length + 3)}
      onChange={(e) => dispatch({ type: 'title', title: e.target.value })}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
  const navigation = browsing && (
    <FolderBar folder={folder} files={files} edited={edited} disabled={!!task || !!cropping} onStep={step}
      pageLabel={previewOnly ? undefined : pageLabel}
      onDraft={(current) => void showEntry({ ...folder, current, imagesOnly: false })}
      onFilter={(imagesOnly) => {
        const next = { ...folder, imagesOnly }
        const list = visibleFiles(next)
        if (list.includes(folder.current)) setFolder(next)
        else if (list.length) void showEntry({ ...next, current: list[0] })
      }}>
      {previewOnly ? undefined : titleInput}
    </FolderBar>
  )
  const sidebarButton = (
    <ToolButton icon={compact && !browsing ? 'pages' : 'sidebar'}
      label={browsing ? 'Dateien und Seiten ein-/ausblenden' : compact ? 'Seitenübersicht' : 'Seitenleiste ein-/ausblenden'}
      pressed={sidebarOpen} onClick={() => setSidebarOpen((o) => !o)} />
  )
  const sideTabs = browsing && (
    <div className="side-tabs" role="group" aria-label="Ansicht der Seitenleiste">
      <button aria-pressed={filesOpen} onClick={() => { setSideMode('files'); setSelecting(false) }}>
        <Icon name="open" width={14} />Dateien
      </button>
      <button aria-pressed={pagesOpen} disabled={empty} onClick={() => setSideMode('pages')}>
        <Icon name="pages" width={14} />{source?.slideFormat ? 'Folien' : 'Seiten'}
      </button>
    </div>
  )
  const inlineInvoice = (browsing || preview) && invoice && invoice.kind === 'invoice'

  return (
    <PlacedPages value={placed}>
    <div className={`app${quick ? ' quick' : ''}${focus ? ' focus' : ''}`}>
      <div className="chrome">
      {!start && (
      <header className={`toolbar${previewOnly ? ' preview-header' : ''}${compact ? ' is-compact' : ''}`}>
        {!quick && !focus && !searchOpen && <ToolButton icon="home" label="Zur Startseite"
          disabled={!!task || !!cropping} onClick={() => {
            if (edited.size || recoverable) {
              if (!window.confirm('Zur Startseite wechseln und ungesicherte Änderungen verwerfen?')) return
              drafts.current.clear()
            }
            closeDocument(true)
          }} />}
        {!focus && !searchOpen && folder?.parentMail && <>
          <button className="tool" aria-label="Zurück zur E-Mail" title={'Zurück zu '+folder.parentMail.file.name}
            disabled={!!task || !!cropping} onClick={()=>closeDocument()}><ArrowLeft size={18}/></button>
          {!previewOnly && <ToolButton icon="print" label="Anhang drucken …" onClick={print} />}
        </>}
        {(!searchOpen || previewOnly) && browsing && !quick && sidebarButton}
        {(!searchOpen || previewOnly) && navigation}
        {previewOnly ? (
          <>
            {!browsing && <strong>{preview?.name ?? folder?.current.name ?? (state.title || 'Schnellansicht')}</strong>}
            {!browsing && taskStatus}
            {preview && snippets.has(preview) && !focus && <select className="snippet-type" aria-label="Textformat"
              value={preview.name.split('.').at(-1)} onChange={e => void openSelection([snippet(preview, e.target.value as Format)])}>
              {Object.entries(formats).map(([type, label]) => <option value={type} key={type}>{label}</option>)}
            </select>}
            {!quick && !focus && preview && !previewError && <ToolButton icon="print" label="Drucken …" onClick={print} />}
            {!quick && !focus && inlineInvoice && <ToolButton icon="invoice" label="Rechnungsdaten" pressed={invoiceOpen} onClick={() => setInvoiceOpen(!invoiceOpen)} />}
            {!quick && !focus && folder?.current.path && <ToolButton icon="more" label="Mehr" onClick={(e) =>
              setMenu({ ...below(e.currentTarget.getBoundingClientRect()), kind: 'file', entry: folder.current })} />}
            <button className="button" onClick={() => quick ? void dismissPreview() : focus ? setFocus(false) : closeDocument()}>
              {focus ? 'Fokus beenden' : 'Schließen'}
            </button>
          </>
        ) : searchOpen ? (
          <>
            {searchField}
            <ToolButton icon="up" label="Vorheriger Treffer" disabled={!hitOrder.length} onClick={() => jump(-1)} />
            <ToolButton icon="down" label="Nächster Treffer" disabled={!hitOrder.length} onClick={() => jump(1)} />
            <button className="button is-quiet search-cancel" onClick={() => { setQuery(''); setSearchOpen(false) }}>
              <Icon name="check" width={15} />
              Fertig
            </button>
          </>
        ) : (
          <>
            {!browsing && sidebarButton}
            {!browsing && (
              <div className="title">
                {titleInput}
                <span className="title-meta">{pageLabel}</span>
              </div>
            )}
            {!compact && pages.some((page) => page.annotations?.some((a) => a.type === 'highlight')) && <ToolButton icon="marker"
              label="Markierungen und Notizen" pressed={highlightsOpen} onClick={toggleHighlights} />}
            {source?.signed && !smallFolder && <ToolButton icon="signature" label="Digitale Signaturen prüfen" onClick={() => setCertificateOpen(true)} />}
            {inlineInvoice && <ToolButton icon="invoice" label="Rechnungsdaten" pressed={invoiceOpen}
              onClick={() => setInvoiceOpen((open) => !open)} />}
            {!compact && !browsing && taskStatus}
            {!compact && (state.history.past.length > 1 || canRedo) && (
              <div className="toolbar-group">
                <ToolButton icon="undo" label={`Widerrufen (${MOD}Z)`} disabled={!canUndo} onClick={() => dispatch({ type: 'undo' })} />
                {canRedo && <ToolButton icon="redo" label={`Wiederholen (⇧${MOD}Z)`} onClick={() => dispatch({ type: 'redo' })} />}
              </div>
            )}
            {!compact && <button className="button zoom-menu" aria-label="Zoom und Ansicht" aria-haspopup="menu"
              onClick={(e) => setMenu({ ...below(e.currentTarget.getBoundingClientRect()), kind: 'zoom' })}>
              {Math.round(scale * 100)} % <Icon name="down" width={13} />
            </button>}
            {!smallFolder && <ToolButton icon="search" label="Im Dokument suchen" onClick={() => setSearchOpen(true)} />}
            <button className="tool markup-toggle" title={'Bearbeiten ' + shortcutLabel(bindings.markup)} aria-label="Bearbeiten"
              aria-pressed={markupOpen} onClick={() => setMarkupOpen((o) => !o)}>
              <Icon name="markup" /><span>Bearbeiten</span>
            </button>
            <ToolButton icon="more" label="Mehr" onClick={openDocumentMenu} />
            {source?.slideFormat && <button className="button is-primary present-button" aria-label="Präsentieren" title={'Ab dieser Folie präsentieren ' + shortcutLabel(bindings.presentHere)}
              onClick={()=>setPresenting(Math.max(0,currentIndex))}><Play size={15}/><span>Präsentieren</span></button>}
            <button className={source?.slideFormat ? 'button export-button' : 'button is-primary export-button'} disabled={!!task} onClick={() => setExportMode(compact && selecting && pagesOpen && has ? 'selection' : 'pdf')} aria-haspopup="dialog">
              <Icon name="save" />
              <span>{redacted && !compact ? 'Geschwärzt sichern' : 'Sichern'}</span>
            </button>
          </>
        )}
      </header>
      )}
      {browsing && (task || readStatus) ? <div className="folder-progress">{taskStatus}</div> : null}
      {compact && !browsing && !empty && !previewOnly ? taskStatus : null}
      {markupOpen && !focus && !empty && !compact ? markupBar : null}
      {!quick && !focus && !inlineInvoice && invoice && <InvoiceBar file={invoice} open={invoiceOpen} onToggle={() => setInvoiceOpen((open) => !open)} />}
      {redacted && !focus ? (
        <div className="redaction-note" role="status">
          <Icon name="shield" width={16} />
          Nur die gesicherte Kopie ist geschwärzt. {hasInvoice ? 'Die Rechnungs-XML wird entfernt. Original und Arbeitskopie bleiben ungeschwärzt.' : 'Das Original und die Arbeitskopie enthalten weiterhin den vollständigen Text.'}
        </div>
      ) : null}
      </div>

      <CodeHints.Provider value={codeHints}>
      <main className={`workspace${dropping ? ' is-dropping' : ''}`} {...(quick || focus ? {} : dropHandlers)}>
        {filesOpen && (
          <FileSidebar folder={folder} files={files} edited={edited} disabled={!!task || !!cropping}
            width={sidebarWidth} compact={compact} onResize={startResize}
            onContext={(entry, x, y) => setMenu({ kind: 'file', entry, x, y })}
            onChoose={(current) => {
              if (current !== folder.current) void showEntry({ ...folder, current })
              else if (compact) setSidebarOpen(false)
            }}>
            {sideTabs}
          </FileSidebar>
        )}
        {preview ? (
          previewError ? <p className="preview-message" role="alert">{previewError}</p> :
          <InvoicePreview remember={recovery && !quick} key={previewId} data={xmlInvoice?.kind === 'invoice' ? xmlInvoice.data : undefined}>
            <FilePreview onAttachment={openAttachment} file={preview} paused={paused} remember={recovery && !quick} />
          </InvoicePreview>
        ) : quick && empty ? (
          <p className="preview-message">{task ? 'Wird geladen …' : 'Keine Vorschau verfügbar.'}</p>
        ) : empty ? (
          <EmptyState session={session} onRecent={isDesktop && recovery ? item=>{
            if (task || switching.current) return
            void reopenRecent(item).then(result=>result instanceof File ? openSelection([result]) : browse(result))
              .catch(()=>toast('Der Eintrag ist nicht mehr verfügbar. Bitte öffne ihn erneut über „Öffnen …“.'))
          } : undefined} onOpen={() => openFiles(0)} onBlank={() => insertBlank(0)}
            onOptions={combinedPicker ? undefined : (anchor) => setMenu({ ...below(anchor), kind: 'open' })}
            onUndo={canUndo ? () => dispatch({ type: 'undo' }) : undefined}
            onRedo={canRedo ? () => dispatch({ type: 'redo' }) : undefined}
            status={taskStatus} shortcut={`${MOD}O`} onRestore={restore} onDiscard={discard} onAbout={() => setAbout(true)} />
        ) : (
          <>
            {pagesOpen && compact ? (
              <aside className="pages-panel" aria-label="Seitenübersicht">
                {sideTabs}
                <div className="pages-panel-head">
                  <strong>{selecting && count ? `${count} ausgewählt` : `${pages.length} ${pages.length === 1 ? 'Seite' : 'Seiten'}`}</strong>
                  <button
                    className="button is-quiet"
                    onClick={() => {
                      // Like in Photos: selecting starts from nothing, so a tap never unselects by surprise.
                      if (!selecting) dispatch({ type: 'selectNone' })
                      setSelecting(!selecting)
                    }}
                  >
                    {selecting ? 'Fertig' : 'Auswählen'}
                  </button>
                </div>
                <Sidebar
                  pages={pages}
                  sources={state.sources}
                  fields={state.fields}
                  selection={selection}
                  current={state.current}
                  width={186}
                  onSelect={select}
                  onMove={(gap) => dispatch({ type: 'move', gap })}
                  onDropFiles={importFiles}
                  onContextMenu={onThumbContextMenu}
                  onKeyDown={onSidebarKey}
                  hits={q ? hits.pages : null}
                  grid
                  onTap={(id) => {
                    if (selecting) {
                      dispatch({ type: 'select', id, mode: 'toggle' })
                      return
                    }
                    select(id, 'single')
                    setSidebarOpen(false)
                  }}
                />
              </aside>
            ) : pagesOpen ? (
              <aside className="sidebar" aria-label="Seitenübersicht" style={{ width: sidebarWidth }}>
                {sideTabs}
                <form className="page-nav" onSubmit={(e) => {
                  e.preventDefault()
                  const input = e.currentTarget.elements.namedItem('page') as HTMLInputElement
                  const page = pages[Number(input.value) - 1]
                  if (page) select(page.id, 'single')
                  input.blur()
                }}>
                  <label>{source?.slideFormat ? 'Folie' : 'Seite'} <input key={currentIndex} name="page" aria-label={source?.slideFormat ? 'Gehe zu Folie' : 'Gehe zu Seite'} defaultValue={currentIndex + 1}
                    inputMode="numeric" pattern="[0-9]+" onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => { e.currentTarget.value = String(currentIndex + 1) }} /></label> von {pages.length}
                  <ToolButton icon="bookmark" label="Lesezeichen" pressed={bookmarksOpen} onClick={() => setBookmarksOpen((o) => !o)} />
                </form>
                {bookmarksOpen ? (
                  <Bookmarks pages={pages} current={state.current} onJump={(id) => select(id, 'single')}
                    onChange={(pageId, titles) => dispatch({ type: 'bookmarks', pageId, titles })} />
                ) : <>
                <Sidebar
                  pages={pages}
                  sources={state.sources}
                  fields={state.fields}
                  selection={selection}
                  current={state.current}
                  width={sidebarWidth}
                  onSelect={select}
                  onMove={(gap) => dispatch({ type: 'move', gap })}
                  onDropFiles={importFiles}
                  onContextMenu={onThumbContextMenu}
                  onKeyDown={onSidebarKey}
                  hits={q ? hits.pages : null}
                  actions={pageActions}
                />
                {count > 1 && count < pages.length ? (
                  <button className="sidebar-fab" onClick={() => setExportMode('selection')}>
                    <Icon name="save" width={16} />Auswahl sichern
                  </button>
                ) : (
                  <button className="sidebar-fab" onClick={() => openFiles(pages.length)}>
                    <Icon name="plus" width={17} />Datei hinzufügen
                  </button>
                )}
                </>}
                <div className="sidebar-resize" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label="Seitenleistenbreite" />
              </aside>
            ) : null}
            <Viewer
              remember={!quick && recovery}
              copyArea={{ pageId: areaPage, activate: setAreaPage,
                copy: (id, area) => { const p = pages.find((item) => item.id === id); if (p) void copyImage(p, area) } }}
              readOnly={quick || focus}
              pages={pages}
              sources={state.sources}
              zoom={zoom}
              current={state.current}
              scrollRequest={scrollRequest}
              onScrolledTo={onScrolledTo}
              onScale={setScale}
              query={hits.query === q ? q : ''}
              activeHit={activeHit}
              markup={markup}
              forms={{ values: state.fields, onChange: (sourceId, name, value) => dispatch({ type: 'field', sourceId, name, value }) }}
              ocr={state.ocr}
              padding={compact ? 8 : 24}
              fitEach={compact}
              crop={cropping}
              onCrop={applyCrop}
              onCancelCrop={endCrop}
              onPlace={quick || focus ? undefined : place}
              onZoom={setZoom}
            />
          </>
        )}
        {!empty && !quick && !focus && !invoiceOpen && highlightsOpen && <Highlights pages={pages} edit={editNote} setEdit={setEditNote}
          onClose={toggleHighlights} onJump={(target) => {
            dispatch({ type: 'selectAnnotation', target })
            dispatch({ type: 'scrolledTo', id: target.pageId })
            if (compact) setHighlightsOpen(false)
            requestAnimationFrame(() => document.querySelector('.viewer [data-ann="' + CSS.escape(target.id) + '"]')?.scrollIntoView({ block: 'center' }))
          }}
          onSave={(pageId, annotation) => dispatch({ type: 'updateAnnotation', pageId, annotation })}
          onRemove={({ pageId, id }) => dispatch({ type: 'removeAnnotation', pageId, id })} />}
            {!quick && !focus && invoiceOpen && invoice && invoice.kind === 'invoice' ? (
              <InvoicePanel key={source?.id ?? invoice.filename} standalone={!!preview} file={invoice} compact={invoiceCompact} onClose={() => setInvoiceOpen(false)}
                onDownload={() => {
                  const name = preview ? invoice.filename : source.name.replace(/\.pdf$/i, '') + '.xml'
                  void download(invoice.xml, name, 'application/xml').catch(() => toast('Die Rechnungs-XML konnte nicht gesichert werden.'))
                }} />
            ) : null}
        {dropping ? <div className="drop-hint">{empty ? 'Loslassen zum Öffnen' : 'Loslassen, um am Ende anzuhängen'}</div> : null}
      </main>
      </CodeHints.Provider>

      {compact && !quick && !focus && !empty ? (
        markupOpen ? (
          markupBar
        ) : pagesOpen && selecting ? (
          <BottomBar
            label="Ausgewählte Seiten"
            actions={[
              { icon: 'up', label: 'Nach vorn', disabled: !has, run: () => dispatch({ type: 'nudge', delta: -1 }) },
              { icon: 'down', label: 'Nach hinten', disabled: !has, run: () => dispatch({ type: 'nudge', delta: 1 }) },
              { icon: 'rotateRight', label: 'Drehen', disabled: !has, run: () => dispatch({ type: 'rotate', delta: 90 }) },
              { icon: 'duplicate', label: 'Duplizieren', disabled: !has, run: () => dispatch({ type: 'duplicate' }) },
              { icon: 'combine', label: 'Auf A4', disabled: !has, run: () => combine(selectedPages) },
              { icon: 'trash', label: 'Löschen', disabled: !has, danger: true, run: () => dispatch({ type: 'remove' }) },
            ]}
          />
        ) : null
      ) : null}

      <input
        ref={fileInput}
        type="file"
        accept={empty ? [ACCEPT, ...Object.keys(previewTypes).map((ext) => '.' + ext)].join(',') : ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const chosen = [...e.target.files!]
          if (insertAt.current === null && pages.length && chosen.length) void openSelection(chosen)
          else importFiles(chosen, insertAt.current ?? pages.length)
          insertAt.current = null
          e.target.value = ''
        }}
      />
      {areaPage && pages.some((p) => p.id === areaPage) && <div className="area-instruction">
        Bereich aufziehen · {MOD}C zum Kopieren <button className="button" onClick={() => setAreaPage(undefined)}>Abbrechen</button>
      </div>}
      <input ref={folderInput} type="file" multiple hidden {...{ webkitdirectory: '' }}
        onChange={(e) => {
          if (e.target.files?.length) browse(webFolder([...e.target.files]))
          e.target.value = ''
        }} />
      <input
        ref={signatureInput}
        type="file"
        accept="application/json,.json,image/png,image/jpeg,image/webp,image/heic,.heic"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          try {
            const isJson = file.type === 'application/json' || /\.json$/i.test(file.name)
            const added = isJson ? importSignatures(await file.text(), signatures) : [await (await import('./pdf/signature-image')).signatureFromImage(file)]
            setSignatures((all) => [...all, ...added])
            toast(added.length ? `${added.length === 1 ? 'Eine Unterschrift' : `${added.length} Unterschriften`} importiert.` : 'Diese Unterschriften sind schon vorhanden.', true)
          } catch (err) {
            toast(err instanceof SignatureFileError ? err.message : 'Die Unterschriften konnten nicht gelesen werden.')
          }
        }}
      />

      {presenting !== undefined && !empty && <Presentation pages={pages} index={presenting} sources={state.sources} fields={state.fields}
        close={i=>{setPresenting(undefined);dispatch({type:'scrolledTo',id:pages[i].id});setScrollRequest(n=>n+1)}}/>}
      {proof && <DocumentProof {...proof} onClose={()=>setProof(undefined)} onConfirm={save=>void outputPrint(undefined, save, proof)}/>}
      {printOpen && !empty && <PrintDialog pages={pages} sources={state.sources} fields={state.fields}
        onClose={() => setPrintOpen(false)} onPrint={(settings, save) => void outputPrint(settings, save)} />}
      {certificateOpen && !empty && <CertificateDialog
        original={source?.signed ? source.bytes ?? undefined : undefined}
        changed={!originalPdf(pages, state.sources, state.fields) && (hasInvoice || pages.some((p) => state.sources[p.sourceId].signed))}
        prepare={async () => originalPdf(pages, state.sources, state.fields) ??
          (await import('./pdf/export')).buildPdf(pages, state.sources, state.title, undefined, { fields: state.fields, ocr: state.ocr, flatten: redacted, keepText: true })}
        save={(bytes) => download(bytes, (state.title || 'Dokument') + ' – signiert.pdf')}
        onClose={() => setCertificateOpen(false)} />}
      {exportMode && !empty ? (
        <ExportDialog mode={exportMode} count={pages.length} selected={pages.flatMap((p, i) => selection.has(p.id) ? [i + 1] : [])}
          redacted={redacted}
          invoiceStatus={(numbers) => {
            if (!hasInvoice) return
            const list = numbers.map((n) => pages[n - 1])
            if (!containsInvoice(list, state.sources)) return
            return !redacted && originalInvoice(list, state.sources, state.fields) ? 'original' : 'edited'
          }}
          onClose={() => setExportMode(null)}
          onSave={(request) => {
            setExportMode(null)
            const suffix = request.numbers.length < pages.length ? ' – Auswahl' : ''
            void exportPdf(pages, suffix + (request.compress ? ' – klein' : ''), {}, request)
          }} />
      ) : null}
      {settingsOpen && <Shortcuts bindings={bindings} onSave={setBindings} onClose={() => setSettingsOpen(false)} />}
      {about ? <AboutDialog onShortcuts={() => { setAbout(false); setSettingsOpen(true) }} recovery={recovery} onRecovery={changeRecovery} onClose={() => setAbout(false)} /> : null}
      {jbig2Warning ? (
        <Jbig2Dialog
          onAnswer={(save) => {
            setJbig2Warning(false)
            if (save) saveWithoutJbig2()
          }}
        />
      ) : null}

      {passwordRequest ? (
        <PasswordDialog key={passwordRequest.id} name={passwordRequest.name} wrong={passwordRequest.wrong} onAnswer={passwordRequest.answer} />
      ) : null}

      {signatureDialog ? (
        <SignatureDialog
          onClose={() => setSignatureDialog(false)}
          onSave={(s) => {
            setSignatures((all) => [...all, s])
            setSignature(s)
            setSignatureDialog(false)
            chooseTool('signature')
          }}
        />
      ) : null}

      {menu ? <Menu x={menu.x} y={menu.y} items={menu.kind === 'file' ? fileActions(menu.entry, true) : menu.kind === 'open' ? openMenu() : menu.kind === 'zoom' ? zoomMenu() : menu.kind === 'page' ? pageMenu() : menu.kind === 'more' ? moreMenu() : menu.kind === 'gap' ? gapMenu(menu.at) : documentMenu()}
          onClose={() => setMenu(null)} /> : null}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast${t.note ? ' is-note' : ''}`}>
            <span>{t.text}</span>
            {t.action ? (
              <button
                className="toast-action"
                onClick={() => {
                  setToasts((all) => all.filter((x) => x.id !== t.id))
                  t.action!.run()
                }}
              >
                {t.action.label}
              </button>
            ) : null}
            <button aria-label="Schließen" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
              <Icon name="close" width={14} height={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
    </PlacedPages>
  )
}

function ToolButton({ icon, label, pressed, disabled, onClick }: { icon: IconName; label: string; pressed?: boolean; disabled?: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button type="button" className="tool" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  )
}
