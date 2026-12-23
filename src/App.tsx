import {DrawingLayers} from './components/DrawingLayers'
import { tr, translateLabel, useLanguage } from './locale'
import { ArrowLeft, ChevronDown, ExternalLink, Maximize2, Play, Save, X } from 'lucide-react'
import { mediaKey as handleMediaKey } from './components/Playback'
import { CompareDialog } from './components/CompareDialog'
import { FolderPreview } from './components/FolderPreview'
import { FileChanges } from './components/FileChanges'
import { CommandPalette } from './components/CommandPalette'
import { CorrectionDialog } from './components/CorrectionDialog'
import { Presentation } from './components/Presentation'
import { useCallback, useLayoutEffect, useEffect, useMemo, useReducer, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { detectFormat, formats, snippet, snippets, type Format } from './model/paste'
import { pagePng } from './components/AreaCopy'
import { PlacedPages, type MarkupStyle, type Signature, type Tool } from './components/AnnotationLayer'
import { commands, readBindings, commandIds, chord, shortcutLabel } from './components/Shortcuts'
import { PrintDialog } from './components/PrintDialog'
import type { PrintSource } from './pdf/print'
import { openMessages } from './model/openMail'
import { Highlights } from './components/Highlights'
import { CodeHints } from './components/CodeTarget'
import { codeHintKey } from './model/codeHints'
import { SignatureWarning, useSignatureCheck } from './components/SignatureCheck'
import { CertificateDialog } from './components/CertificateDialog'
import { UpdateNotice } from './components/Updates'
import { exitCancelled } from './updater'
import { SettingsDialog, type SettingsTab } from './components/SettingsDialog'
import { Bookmarks } from './components/Bookmarks'
import { BottomBar } from './components/BottomBar'
import { ExportDialog, type ExportMode } from './components/ExportDialog'
import { InvoiceBar, InvoicePanel, InvoicePreview } from './components/InvoicePanel'
import { containsInvoice, originalInvoice, originalPdf, type InvoiceFile } from './model/invoice'
import { hasRedactions } from './model/redactions'
import { EmptyState } from './components/EmptyState'
import { MarkupBar } from './components/MarkupBar'
import { PhotoEditor } from './components/PhotoEditor'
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
import { recognitionCache } from './ocr/cache'
import { isScan } from './ocr/scans'
import { useRecognition, type Task } from './ocr/useRecognition'
import { directFormat, diskMatches, originalFormat, saveName } from './model/save'
import type { ExportRequest } from './pdf/files'
import type { CompressStats } from './pdf/compress'
import { A4, ACCEPT, ImportError, blankSource, importFile, type PasswordAnswer } from './pdf/import'
import { releaseSource } from './pdf/pdfjs'
import { countMatches, normalizeQuery, pageStrings } from './pdf/text'
import { hasEdits, loadSessions, saveSessions, snapshot, type Session } from './persist'
import { FileSidebar } from './components/FileSidebar'
import { FolderBar } from './components/FolderBar'
import { FilePreview } from './components/FilePreview'
import type { ArchiveRow } from './model/archiveFile'
import { baseName, extraImages, fileType, folderName, isArchive, makeFolder, previewType, visibleFiles, webFolder, type Folder, type FolderEntry } from './model/folder'
import { confirmed, copyPng, CopyNameTaken, fileDigest, replaceDocument, entryForPath, rememberRecent, forgetRecent, reopenRecent, chooseFolder, combinedPicker, dismissPreview, inheritOrigin, protectedFiles, folderFor, pathOf, chooseFiles, isDesktop, onFilesOpened, download, takeOpenedFiles } from './desktop'
import { pointerAt, useFinderKeyboard, useFinderPointer } from './finderWindow'
import { COMPACT, useMedia } from './useMedia'
import { findAnnotation, initialState, pagesOf, reducer, type State, type Action } from './state'
import type { Annotation } from './model/types'

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4]
// Photos can be far larger than the window.
const PHOTO_STEPS = [0.05, 0.1, 0.15, ...ZOOM_STEPS]
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const macWindow = isDesktop && navigator.platform.startsWith('Mac')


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
  canRemember: boolean
  answer: (password: PasswordAnswer) => void
}

type MenuState = { x: number; y: number } & (
  /** `from` is the page whose hover actions opened it, `on` the page of a context menu. */
  | { kind: 'page'; from?: string; on?: string }
  | { kind: 'file'; entry: FolderEntry }
  /** `text` is what was selected when the menu opened. */
  | { kind: 'image'; id: string; text: string }
  | { kind: 'gap'; at: number }
  | { kind: 'document' | 'preview' | 'more' | 'zoom' | 'open' | 'save' }
)

// Images open without a sidebar until the user shows it; documents and folders are the other way round.
const sidebarKey = (folder?: Folder) => folder?.fromImage ? 'sidebar-image' : 'sidebar-document'
const sidebarWanted = (folder?: Folder, pages = 1) => {
  const saved = localStorage.getItem(sidebarKey(folder))
  return saved ? saved === 'open' : !folder?.fromImage || pages > 1
}

function changed(doc: State) {
  if (!pagesOf(doc).length) return false
  if (doc.disk) return !diskMatches(doc)
  return !!doc.restoredEdit || hasEdits(doc.title, pagesOf(doc), doc.sources, doc.fields)
}

export default function App({ quick = false, finderPath }: { quick?: boolean; finderPath?: string }) {
  useLanguage()
  const MOD = isMac ? '⌘' : tr("Strg+")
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
  const [sidebarOpen, setSidebarOpen] = useState(() => innerWidth > 820 && sidebarWanted())
  const [bindings, setBindings] = useState(readBindings)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>()
  const [proof,setProof] = useState<PrintSource>()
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
  const [comparing,setComparing]=useState(false)
  const [palette,setPalette]=useState(false)
  const [correcting,setCorrecting]=useState(false)
  const [selecting, setSelecting] = useState(false)
  const [cropping, setCropping] = useState<CropRequest | null>(null)
  const [photoId,setPhotoId] = useState<string>()
  const photoPage = photoId ? pages.find(p=>p.id===photoId) : undefined
  const [task, setTask] = useState<Task | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pdfPasswords] = useState(() => new Map<string,string>())
  useEffect(() => {
    const clear = () => pdfPasswords.clear()
    window.addEventListener('pagehide', clear)
    return () => { window.removeEventListener('pagehide', clear); clear() }
  }, [pdfPasswords])
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  useFinderPointer(finderPath !== undefined)
  useFinderKeyboard(!!finderPath, fullscreen || !!passwordRequest)
  const currentPassword = useRef(passwordRequest)
  currentPassword.current = passwordRequest
  const disposed = useRef(false)
  const [sessions, setSessions] = useState<Session[]>([])
  const [dropping, setDropping] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const signatureInput = useRef<HTMLInputElement>(null)
  const [saveError, setSaveError] = useState('')
  const saving = useRef(false)
  const [exportMode, setExportMode] = useState<ExportMode | null>(null)
  const insertAt = useRef<number | null>(null)
  // Keep unclaimed drafts alongside the documents currently being edited.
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
  const recoverable = useMemo(() => changed(state), [state])
  if (folder && recoverable) edited.add(folder.current)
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

  const { recognise, stop, recognized, dismissRecognition, status: readStatus, running: reading } = useRecognition({ sources: state.sources, ocr: state.ocr, dispatch, toast })

  useEffect(() => {
    const previous = state.sources
    return () => {
      for (const id of Object.keys(previous)) {
        if (disposed.current || !latest.current.sources[id]) releaseSource(id)
      }
    }
  }, [state.sources])

  // An offer to start something has served its purpose once something runs.
  useEffect(() => {
    if (task || reading) setToasts((all) => all.filter((t) => !t.action))
  }, [task, reading])
  const recogniseRef = useRef(recognise)
  recogniseRef.current = recognise

  // Restore immediately, even when automatic recognition is delayed or off.
  useEffect(() => {
    let active = true
    const missing = pages.filter(p => !latest.current.ocr[p.sourceId]?.[p.index])
    void recognitionCache.restore(missing, state.sources).then(results => {
      if (!active) return
      for (const [sourceId, byPage] of Object.entries(results)) {
        for (const [index, page] of Object.entries(byPage)) {
          dispatch({ type: 'ocr', sourceId, index: Number(index), page })
        }
      }
    })
    return () => { active = false }
  }, [pages, state.sources])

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
    let live=true
    void loadSessions().then(stored=>{
      if (!live || localStorage.getItem('recovery')==='off') return
      setSessions(stored)
      setPersisting(true)
    }).catch(()=>{if (live) toast(tr("Entwürfe konnten nicht geladen werden. Bitte sichere Änderungen manuell."))})
    return ()=>{live=false}
  }, [quick,toast])

  const unsaved = recoverable || drafts.current.size>0
  const flushDrafts = useRef<()=>Promise<boolean>>(async()=>false)
  useEffect(()=>{
    if (quick || !recovery || !persisting) return
    const active = [...(recoverable ? [state] : []),...drafts.current.values()]
    const snapshots = active.map(doc=>snapshot(doc.title,pagesOf(doc),doc.sources,doc.fields,doc.ocr,
      !!(doc.disk?.saved || doc.restoredEdit)))
    // Imported protected PDFs hold plaintext in memory. Keep those drafts
    // out of IndexedDB, including placed pages and mixed documents.
    const eligible = snapshots.filter(doc => !Object.values(doc.sources).some(source => source.encrypted))
    let pending: Promise<boolean> | undefined
    const flush = ()=>pending ??= saveSessions(eligible.concat(sessions)).then(()=>eligible.length === snapshots.length).catch(error=>{
      pending=undefined
      toast(tr("Entwürfe konnten nicht gespeichert werden. Bitte sichere Änderungen manuell."))
      throw error
    })
    flushDrafts.current=flush
    const write=()=>void flush().catch(()=>undefined)
    const timer=setTimeout(write,300)
    window.addEventListener('pagehide',write)
    return ()=>{clearTimeout(timer);window.removeEventListener('pagehide',write)}
  },[quick,recovery,persisting,recoverable,pages,state.sources,state.title,state.fields,state.ocr,state.disk,folder,sessions,toast])

  useEffect(()=>{
    if (quick) return
    if (isDesktop) {
      void import('@tauri-apps/api/core').then(({invoke})=>invoke('set_unsaved',{dirty:unsaved})).catch(()=>{})
    } else if (unsaved) {
      const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
      window.addEventListener('beforeunload',warn)
      return ()=>window.removeEventListener('beforeunload',warn)
    }
  },[quick,unsaved])

  // Show the pages an edit touched. Annotation edits leave the view where it is.
  const layoutKey = pages.map((p) => `${p.id}:${p.sourceId}:${p.rotation}:${p.crop ? Object.values(p.crop) : ''}`).join()
  useEffect(() => setScrollRequest((n) => n + 1), [layoutKey])

  useEffect(() => {
    document.title = pages.length ? `${state.title || tr("Unbenannt")} – Lupia` : 'Lupia'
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
          const read = page.correctedText ?? state.ocr[page.sourceId]?.[page.index]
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
      tr("{0} bei der Suche übergangen.", n === 1 ? tr("Eine Seite ist ein Scan ohne Text und wird") : tr("{0} Seiten sind Scans ohne Text und werden", n)),
      true,
      { label: tr("Text erkennen"), run: () => recogniseRef.current(scanPages) },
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
    previewOnly: quick,
    passwords: quick ? undefined : pdfPasswords,
    askPassword: request => disposed.current ? Promise.resolve(null) :
      new Promise(answer => setPasswordRequest({ id: Math.random(), ...request, answer })),
    notify: (text) => toast(text, true),
  })

  const archiveAccess = {
    passwords: quick ? undefined : pdfPasswords,
    // Thumbnails load in the background and must not replace an open prompt.
    askPassword: (request: Omit<PasswordRequest, 'id' | 'answer'>) => disposed.current ? Promise.resolve(null) :
      new Promise<PasswordAnswer>(answer => setPasswordRequest({ id: Math.random(), ...request, answer: value => {
        if (!value) setPasswordRequest(null)
        answer(value)
      } })),
    done: () => setPasswordRequest(null),
  }

  const switching = useRef(false)
  const showEntry = async (next: Folder, loaded?: File, closing = false) => {
    if (switching.current || task || cropping) return
    const reloading = next === folder && !loaded && !closing
    if (reloading && changed(latest.current)) return
    switching.current = true
    setTask({ label: tr("„{0}“ wird geladen", next.current.name), progress: null })
    try {
      let doc = drafts.current.get(next.current)
      let media: File | undefined
      let failure = ''
      let drawing: File | undefined
      if (!doc) {
        try {
          const entry = reloading && next.current.path ? entryForPath(next.current.path) : next.current
          const file = loaded ?? await entry.load()
          if ((!fileType(file.name) || previewType(file.name)) && !/\.(pptx|odp|ppt|key)$/i.test(file.name)) {
            media = file
            doc = initialState
          } else {
            if (Object.hasOwn(extraImages, file.name.split('.').at(-1)!.toLowerCase())) drawing = file
            const imported = await readDocument(file)
            const sources = protectedFiles.has(file) ? imported.map((source) => ({ ...source, encrypted: true })) : imported
            if (disposed.current) {
              for (const source of sources) releaseSource(source.id)
              return
            }
            if (!sources.length) return
            doc = reducer(initialState, { type: 'import', sources, before: null })
            const path = pathOf(file)
            if (isDesktop && !quick && path && path === next.current.path && sources.length === 1 && originalFormat(sources[0])) {
              const digest = await fileDigest(file).catch(() => undefined)
              if (digest) doc.disk = {path, digest, sourceId:sources[0].id, pageId:pagesOf(doc)[0].id,
                title:doc.title, pages:pagesOf(doc), fields:doc.fields}
            }
          }
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') return
          if (drawing && !reloading) {
            // Unsupported drawing versions still have useful metadata and sometimes a thumbnail.
            media = drawing
            doc = initialState
          } else {
            if (reloading || next.entries.length < 2) throw e
            // Keep the folder controls available even if a sibling is corrupt or has disappeared.
            failure = e instanceof ImportError ? e.message : tr("„{0}“ konnte nicht geöffnet werden.", next.current.name)
            media = new File([], next.current.name)
            doc = initialState
          }
        }
      }
      if (reloading && changed(latest.current)) {
        for (const id of Object.keys(doc.sources)) releaseSource(id)
        return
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
      setZoom(fileType(next.current.name).startsWith('image/') || /\.(pptx|odp|ppt|key)$/i.test(next.current.name) || quick ? 'page' : 'fit')
      setSideMode('files')
      setSelecting(false)
      if (compact || quick || next.entries !== folder?.entries) {
        setSidebarOpen(!compact && !quick && (next.entries.length > 1 || pagesOf(doc).length > 1) &&
          sidebarWanted(next, pagesOf(doc).length))
      }
      setQuery('')
      setSearchOpen(false)
      setInvoiceOpen(false)
      setBookmarksOpen(false)
      setMarkupOpen(false)
      setTool('select')
      setMenu(null)

    } catch (e) {
      toast(e instanceof ImportError ? e.message : tr("„{0}“ konnte nicht geöffnet werden.", next.current.name))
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
    if (next && (edited.size || (pages.length && !folder && recoverable))) return toast(tr("Bitte schließe zuerst die bearbeiteten Dateien."))
    if (next) void showEntry(next)
    else if (next === undefined) toast(tr("In diesem Ordner wurden keine unterstützten Dateien gefunden."))
  }

  const openFolder = () => {
    if (!isDesktop) return folderInput.current?.click()
    void chooseFolder().then(browse).catch(() => toast(tr("Ordner konnte nicht geöffnet werden.")))
  }

  const openSelection = async (selection: File[]) => {
    const file = selection[0]
    const existing = folder?.entries.find((entry) => entry.path && entry.path === pathOf(file))
    if (existing && folder) {
      if (existing !== folder.current) await showEntry({ ...folder, current: existing, imagesOnly: folder.imagesOnly && fileType(file.name).startsWith('image/') }, file)
      return
    }
    if (edited.size || (pages.length && !folder && recoverable)) {
      toast(tr("Bitte sichere deine Änderungen und schließe das Dokument zuerst."))
      return
    }
    const siblings = finderPath === undefined && selection.length === 1 && fileType(file.name) !== 'application/pdf'
      ? await folderFor(file).catch(() => undefined) : undefined
    const entries = selection.map((f) => ({ name: f.name, load: async () => f, path: pathOf(f) }))
    const next = siblings ?? makeFolder(tr("Auswahl"), entries, selection.length === 1 ? file.name : undefined)
    if (next) await showEntry(next, selection.length === 1 ? file : undefined)
    else toast(tr("Dieses Dateiformat wird nicht unterstützt."))
  }

  // Imports run one after another, so files dropped in quick succession keep their order.
  const importQueue = useRef(Promise.resolve())
  const queued = useRef(0)
  const importFiles = (files: File[], at: number, external = false) => {
    if (files.length === 0 || (quick && !external)) return
    if (files.some((f) => previewType(f.name) || !fileType(f.name)) || (files.length === 1 && (external || (!pagesRef.current.length && !queued.current)) && fileType(files[0].name))) {
      void openSelection(files)
      return
    }
    if (!pages.length && drafts.current.size) return toast(tr("Bitte schließe zuerst die bearbeiteten Dateien."))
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
        label: tr("„{0}“ wird geladen{1}", file.name, more > 0 ? tr(" (noch {0})", more) : ''),
        progress: files.length > 1 ? i / files.length : null,
        cancel,
      })
      try {
        const added = await readDocument(file)
        sources.push(...added)
      } catch (e) {
        console.error(e)
        toast(e instanceof ImportError ? e.message : tr("„{0}“ konnte nicht importiert werden.", file.name))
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
      setSidebarOpen(!compact && sidebarWanted())
    }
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
      }).catch(() => toast(tr("Datei oder Ordner konnte nicht geöffnet werden.")))
      return
    }
    insertAt.current = null
    fileInput.current!.accept = ''
    fileInput.current!.click()
  }

  const openFiles = (at = lastSelectedIndex()) => {
    if (isDesktop) {
      void chooseFiles(!!pages.length).then((selection) => {
        if (Array.isArray(selection)) importFiles(selection, at)
        else browse(selection)
      }).catch(() => toast(tr("Die Auswahl konnte nicht geöffnet werden. Bitte prüfe die Zugriffsrechte.")))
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
    dispatch({ type: 'import', sources: [blankSource(ref ? displayedSize(size, ref) : A4)], before: pages[at]?.id ?? null })
  }

  const inPlace = directFormat(state, folder?.current.path, redacted)
  const save = async () => {
    if (task || saving.current || switching.current || !pages.length) return
    const disk = state.disk
    if (!inPlace || !disk) return isDesktop ? setExportMode('pdf') : exportPdf(pages)
    if (!recoverable) return
    saving.current = true
    setTask({label:tr("Änderungen werden gesichert"), progress:null})
    try {
      const { exportFiles } = await import('./pdf/files')
      const result = await exportFiles(pages, state.sources, state.title, {
        format:inPlace, numbers:pages.map((_,i) => i+1), compress:false,
      }, {fields:state.fields, ocr:state.ocr}, () => {})
      const digest = await replaceDocument(disk.path, disk.digest, result.bytes)
      dispatch({type:'saved', previous:disk, disk:{...disk, digest, pages, fields:state.fields, saved:true}})
      // Refresh this thumbnail and future reads without disturbing other folder drafts.
      if (folder) {
        const updated = entryForPath(disk.path)
        setPreviewId(id => id + 1)
        setFolder({...folder, current:updated, entries:folder.entries.map(e => e === folder.current ? updated : e)})
      }
    } catch (error) {
      setSaveError(error instanceof Error && error.name==='UnsupportedGlyph' ? error.message : error === 'changed'
        ? tr("Die Datei wurde außerhalb der App geändert oder verschoben. Sichere deine Änderungen als Kopie.")
        : tr("Die Originaldatei konnte nicht aktualisiert werden. Du kannst eine Kopie sichern."))
      setExportMode('pdf')
    } finally {
      saving.current = false
      setTask(null)
    }
  }

  const exportPdf = async (list: Page[], suffix = '', { compress = false, withoutJbig2 = false } = {}, request?: ExportRequest) => {
    if (list.length === 0 || task) return
    const single = list === pages && list.length === 1 ? state.sources[list[0].sourceId] : undefined
    const photoCopy = !list[0].correctedText && single?.kind === 'image' && !redacted && !compress && !withoutJbig2
    const plan: ExportRequest = request ?? { format: photoCopy ? originalFormat(single) ?? 'png' : 'pdf', numbers: list.map((_, i) => i + 1), compress }
    const output = plan.numbers.map((n) => list[n - 1])
    if (list.some((p) => state.sources[p.sourceId].signed) &&
        (plan.format !== 'pdf' || plan.compress || plan.password || withoutJbig2 || !originalPdf(output, state.sources, state.fields)) &&
        !await confirmed(tr("Dieser Export übernimmt bisherige digitale Signaturen nicht. Kopie trotzdem erstellen?"))) return
    const invoiceCopy = containsInvoice(output, state.sources)
    const unchangedInvoice = invoiceCopy && !redacted && !plan.compress && !plan.password && !withoutJbig2 &&
      plan.format === 'pdf' && originalInvoice(output, state.sources, state.fields)
    if (!request && !withoutJbig2 && invoiceCopy && !unchangedInvoice) {
      setExportMode(list === pages ? 'pdf' : 'selection')
      return
    }
    if (invoiceCopy && !unchangedInvoice && !redacted && plan.format === 'pdf') suffix += tr(" – ohne Rechnungs-XML")
    if (redacted) suffix += tr(" – geschwärzt")
    if (plan.password) suffix += tr(" – geschützt")
    const title = state.title.trim() || tr("Unbenannt")
    let cancelled = false
    let stats: CompressStats | undefined
    const label = plan.format !== 'pdf' ? tr("Seiten werden exportiert") : plan.password ? tr("PDF wird geschützt") : plan.compress ? tr("Kleineres PDF wird erstellt") : withoutJbig2 ? tr("PDF ohne JBIG2 wird erstellt") : tr("PDF wird erstellt")
    setTask({ label, progress: 0, cancel: () => (cancelled = true) })
    try {
      const { exportFiles } = await import('./pdf/files')
      const progress = (done: number, total: number) => {
        if (cancelled) throw new DOMException(tr("Abgebrochen"), 'AbortError')
        setTask((t) => t && { ...t, progress: done / total })
      }
      const result = await exportFiles(list, state.sources, title, plan, {
        fields: state.fields, ocr: state.ocr, compress: plan.compress, withoutJbig2, flatten: redacted,
        onCompressed: (s) => (stats = s),
      }, progress)
      const name = saveName(title, suffix, result.suffix)
      if (cancelled || !(await download(result.bytes, name, result.mime, true))) return
      if (stats && plan.format === 'pdf') {
        const { savingsMessage } = await import('./pdf/export')
        toast(savingsMessage(result.bytes.length, stats), true)
      }
      if (reading && !unchangedInvoice && plan.keepText !== false && (plan.format === 'pdf' || plan.format === 'split')) toast(tr("Die Texterkennung läuft noch. Seiten, die sie noch nicht gelesen hat, sind im gesicherten PDF nicht durchsuchbar."), true)
    } catch (e) {
      if (e instanceof CopyNameTaken) {
        toast(tr("Diese Datei gibt es schon. Wähle für die Kopie einen neuen Namen."))
      } else if (!(e instanceof DOMException && e.name === 'AbortError')) {
        console.error(e)
        toast(e instanceof Error && e.name==='UnsupportedGlyph' ? e.message : e instanceof Error && e.name === 'Jbig2Error' ? tr("Ein JBIG2-Bild ließ sich nicht umwandeln, das PDF wurde nicht gesichert.") : tr("Der Export ist fehlgeschlagen. Es wurde keine Kopie gesichert."))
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

  const print = () => void outputPrint()
  const outputPrint = async (save = false, allSheets = false) => {
    if ((!pages.length && !preview) || task || previewError) return
    const title = preview?.name.replace(/\.[^.]+$/, '') || state.title || tr("Dokument")
    const current = preview ? 1 : Math.max(1,currentIndex+1)
    const selected = preview ? [] : pages.flatMap((page,i)=>selection.has(page.id) ? [i+1] : [])
    if (!save && !preview && pages.every(p=>state.sources[p.sourceId].kind==='image')) {
      setProof({photos:true,title,current,selected,pages,sources:state.sources,fields:state.fields})
      return
    }
    setTask({ label: save ? tr("PDF wird erstellt") : tr("Druck wird vorbereitet"), progress: null })
    try {
      const original=preview ? undefined : originalInvoice(pages,state.sources,state.fields)
      const bytes = preview ? await (await import('./pdf/preview-print')).previewPdf(preview, allSheets)
        : original ?? await (await import('./pdf/export')).buildPdf(pages, state.sources, title, undefined, { fields: state.fields, ocr: state.ocr })
      if (save) return void await download(bytes, title + '.pdf', 'application/pdf', true)
      const document = await (await import('pdf-lib')).PDFDocument.load(bytes)
      const attachments = preview ? openMessages.get(preview)?.attachments ?? [] : []
      setProof({photos:false,title,current,selected,document,bytes,attachments,originalInvoice:!!original,invoice:!preview && containsInvoice(pages,state.sources)})
    } catch (e) {
      if (e instanceof CopyNameTaken) return toast(tr("Diese Datei gibt es schon. Wähle für die Kopie einen neuen Namen."))
      console.error(e)
      const message = save ? tr("PDF konnte nicht gesichert werden.") : tr("Der Druck konnte nicht vorbereitet werden.")
      toast(e instanceof Error && ['PreviewPrintError','UnsupportedGlyph'].includes(e.name) ? e.message : message)
    } finally { setTask(null) }
  }

  const photo = pages.length === 1 && state.sources[pages[0].sourceId].kind === 'image'
  const zoomStep = (dir: 1 | -1) => {
    const steps = photo ? PHOTO_STEPS : ZOOM_STEPS
    // The viewer reports its scale after rendering, too late for quick repeated steps.
    const from = typeof zoom === 'number' ? zoom : scale
    return dir > 0 ? steps.find((s) => s > from + 0.001) : steps.findLast((s) => s < from - 0.001)
  }
  const zoomBy = (dir: 1 | -1) => {
    const next = zoomStep(dir)
    if (next) setZoom(next)
  }

  const toggleSidebar = () => {
    // On phones it covers the document and closes by itself, which says nothing about a preference.
    if (!compact && !quick) localStorage.setItem(sidebarKey(folder), sidebarOpen ? 'closed' : 'open')
    setSidebarOpen(!sidebarOpen)
  }

  const select = useCallback((id: string, mode: 'single' | 'toggle' | 'range') => {
    dispatch({ type: 'select', id, mode })
    setScrollRequest((n) => n + 1)
  }, [])

  const onScrolledTo = useCallback((id: string) => dispatch({ type: 'scrolledTo', id }), [])

  const restore = (session: Session) => {
    discard(session)
    setSidebarOpen(!compact && sidebarWanted())
    dispatch({ type: 'restore', restoredEdit: session.editedSinceSave, title: session.title, pages: session.pages, sources: session.sources, fields: session.fields, ocr: session.ocr })
  }

  const discard = (session:Session) => setSessions(list=>list.filter(s=>s!==session))

  const changeRecovery = (enabled: boolean) => {
    localStorage.setItem('recovery', enabled ? 'on' : 'off')
    setRecovery(enabled)
    if (!enabled) {
      recognitionCache.clear()
      pdfPasswords.clear()
      setSessions([])
      setPersisting(true)
      void saveSessions([]).catch(()=>toast(tr("Entwürfe konnten nicht gelöscht werden.")))
      if (isDesktop) void forgetRecent().catch(()=>toast(tr("Der Verlauf konnte nicht gelöscht werden.")))
      localStorage.removeItem('reading-positions-v1')
      localStorage.removeItem(codeHintKey)
      for (const key of Object.keys(localStorage)) if (key.startsWith('epub-') || key.startsWith('text-notes-')) localStorage.removeItem(key)
    }
  }

  const beginCrop = (pageId: string, ids: string[]) => {
    const target = pages.find(p=>p.id===pageId)
    if (target && ids.length<=1 && state.sources[target.sourceId].kind==='image') {
      setPhotoId(pageId)
      return
    }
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
  const pageWord = count === 1 ? tr("Seite") : tr("{0} Seiten", count)

  /** One page: alone, so it can be resized, or with the next. Several: those, named, in the order of the list. */
  const combineItems = (): MenuItem[] => {
    if (count !== 1) {
      return [{ label: tr("{0} auf ein A4-Blatt legen", pageNumbers(selectedPages.map((p) => pages.indexOf(p) + 1))), icon: 'combine', disabled: count < 2, run: () => combine(selectedPages) }]
    }
    const [page] = selectedPages
    const next = pages[pages.indexOf(page) + 1]
    return [
      { label: tr("Auf ein A4-Blatt legen"), icon: 'combine', disabled: state.sources[page.sourceId].kind === 'blank', run: () => combine([page]) },
      { label: tr("Mit nächster Seite auf ein A4-Blatt legen"), icon: 'combine', disabled: !next, run: () => next && combine([page, next]) },
    ]
  }

  const pageMenu = (): MenuItem[] => [
    { label: tr("Nach links drehen"), icon: 'rotateLeft', shortcut: shortcutLabel(bindings.left), disabled: !has, run: () => dispatch({ type: 'rotate', delta: -90 }) },
    { label: tr("Nach rechts drehen"), icon: 'rotateRight', shortcut: shortcutLabel(bindings.right), disabled: !has, run: () => dispatch({ type: 'rotate', delta: 90 }) },
    { label: tr("Duplizieren"), icon: 'duplicate', shortcut: shortcutLabel(bindings.duplicate), disabled: !has, run: () => dispatch({ type: 'duplicate' }) },
    { label: tr("Text erkennen …"), icon: 'scanText', disabled: !has || reading, run: () => recognise(selectedPages) },
    { label: tr("Beschneiden …"), icon: 'crop', shortcut: shortcutLabel(bindings.crop), disabled: !has, run: () => startCrop(menu?.kind === 'page' ? (menu.from ?? menu.on) : undefined) },
    ...combineItems(),
    'separator',
    { label: tr("Dateien danach einfügen …"), icon: 'file', run: () => openFiles() },
    { label: tr("Leere Seite danach einfügen"), icon: 'blank', run: () => insertBlank() },
    'separator',
    { label: tr("{0} als PDF sichern …", pageWord), icon: 'export', disabled: !has, run: () => exportPdf(selectedPages, count === 1 ? tr(" – Seite {0}", pages.indexOf(selectedPages[0]) + 1) : tr(" – Auswahl")) },
    'separator',
    { label: tr("{0} löschen", pageWord), icon: 'trash', shortcut: '⌫', disabled: !has, danger: true, run: () => dispatch({ type: 'remove' }) },
  ]

  const onThumbContextMenu = (e: MouseEvent, id: string) => {
    e.preventDefault()
    if (!selection.has(id)) dispatch({ type: 'select', id, mode: 'single' })
    setMenu({ x: e.clientX, y: e.clientY, kind: 'page', on: id })
  }

  const gapMenu = (at: number): MenuItem[] => [
    { label: tr("Dateien hier einfügen …"), icon: 'file', run: () => openFiles(at) },
    { label: tr("Leere Seite hier einfügen"), icon: 'blank', run: () => insertBlank(at) },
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
    const next = makeFolder(tr("Anhang"),[{name:file.name,load:async()=>file}])
    if (!folder || !preview || !next) return
    inheritOrigin(file, preview)
    void showEntry({...next,parent:{folder,file:preview}}, file)
  }

  const openArchived = (row: ArchiveRow, rows: ArchiveRow[]) => {
    if (!folder || !preview) return
    const directory = folderName(row.name)
    // Other formats would decompress everything before each neighbour again.
    const siblings = /\.zip$/i.test(preview.name) ? rows.filter((r) => folderName(r.name) === directory) : [row]
    const names = new Set([baseName(row.name)])
    const unique = [row, ...siblings.filter((r) => r !== row && !names.has(baseName(r.name)) && names.add(baseName(r.name)))]
    const next = makeFolder(baseName(directory) || preview.name,
      unique.map((r) => ({ name: baseName(r.name), load: async () => (await import('./model/archiveFile')).readArchiveEntry(preview, r, switching.current ? archiveAccess : {}) })), baseName(row.name))
    if (next) void showEntry({ ...next, parent: { folder, file: preview } })
  }

  const unpack = async (file: File, row?: ArchiveRow) => {
    if (task || switching.current) return
    const controller = new AbortController()
    setTask({ label: tr("„{0}“ wird entpackt", row ? baseName(row.name) : file.name), progress: null, cancel: () => controller.abort() })
    try {
      const { unpackArchive } = await import('./model/archiveFile')
      const result = await unpackArchive(file, row, archiveAccess, controller.signal, (progress) => setTask((t) => t && { ...t, progress }))
      if (!result) return
      const name = baseName(result.path)
      toast(tr("„{0}“ wurde entpackt.", name) + (result.skipped ? ' ' + tr("Ausgelassene Verknüpfungen und Sonderdateien: {0}", result.skipped) : ''), true, {
        label: isMac ? tr("Im Finder zeigen") : tr("Im Ordner zeigen"),
        run: () => void import('@tauri-apps/plugin-opener').then((m) => m.revealItemInDir(result.path)).catch(() => toast(tr("Ordner konnte nicht geöffnet werden."))),
      })
    } catch (e) {
      toast(e instanceof ImportError ? e.message : tr("„{0}“ konnte nicht entpackt werden.", file.name))
    } finally { setTask(null) }
  }

  const closeDocument = async (home=false) => {
    if (saving.current) return
    if (!home && folder?.parent) {
      const { file, folder: from } = folder.parent
      const archived = isArchive(file.name)
      if (folder.entries.some((entry) => edited.has(entry)) && !await confirmed(archived
        ? tr("Änderungen an Dateien aus diesem Archiv verwerfen?") : tr("Änderungen an diesem Anhang verwerfen?"))) return
      for (const entry of folder.entries) drafts.current.delete(entry)
      void showEntry(from,file,true)
      return
    }
    const draft = drafts.current.keys().next().value
    if (draft && folder) {
      if (edited.has(folder.current) && !await confirmed(tr("Änderungen an dieser Datei verwerfen?"))) return
      // Retain every other draft while closing just this file.
      void showEntry({ ...folder, current: draft, imagesOnly: false }, undefined, true)
      return
    }
    if (!home && recoverable && !await confirmed(tr("Änderungen an diesem Dokument verwerfen?"))) return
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
  const saveWithoutJbig2 = () => exportPdf(pages, tr(" – ohne JBIG2"), { withoutJbig2: true })

  const compatibility: MenuItem[] = jbig2 && !redacted ? [{ label: tr("Ohne JBIG2 sichern …"), icon: 'withoutJbig2' as const, run: () => (jbig2 === 'symbols' ? setJbig2Warning(true) : saveWithoutJbig2()) }] : []

  const openMenu = (): MenuItem[] => [
    { label: tr("Datei öffnen …"), icon: 'file', shortcut: `${MOD}O`, run: () => openFiles(0) },
    { label: tr("Ordner öffnen …"), icon: 'open', run: openFolder },
  ]
  const searchable = !redacted && !reading && pages.some(p => (p.correctedText ?? state.ocr[p.sourceId]?.[p.index])?.lines.length)
    && pages.every(p => {
      const s = state.sources[p.sourceId]
      return !s.signed && !s.encrypted && !s.invoice && !s.slideFormat && !s.copyOnly
    })
  const saveSearchable = () => {
    dismissRecognition()
    void exportPdf(pages, tr(" – durchsuchbar"), {}, {
      format: 'pdf', numbers: pages.map((_, i) => i + 1), compress: false, keepText: true,
    })
  }
  const searchableItem: MenuItem[] = searchable ? [
    { label: tr("Durchsuchbare PDF sichern …"), icon: 'scanText', run: saveSearchable },
  ] : []
  const saveMenu = (): MenuItem[] => [
    ...(inPlace ? searchableItem : []),
    { label:tr("Kopie sichern …"), icon:'duplicate', shortcut:'⇧'+MOD+'S', run:() => setExportMode('pdf') },
    ...(count && count < pages.length ? [{ label:tr("Auswahl sichern …"), icon:'export' as const, run:() => setExportMode('selection') }] : []),
    'separator',
    ...(inPlace !== 'pdf' && !searchable ? [{label:tr("Als PDF sichern …"), icon:'blank' as const, run:() => void exportPdf(pages,'',{}, {format:'pdf',numbers:pages.map((_,i)=>i+1),compress:false})}] : []),
    {label:inPlace === 'pdf' ? tr("Mit Passwort schützen …") : tr("Als geschützte PDF sichern …"), icon:'shield', run:() => setExportMode('protect')},
    ...(pages.length > 1 ? [{label:tr("Einzel-PDFs sichern …"),icon:'split' as const,run:() => setExportMode('split')}] : []),
  ]
  const wholeItem: MenuItem = photo
    ? { label: tr("An Fenster anpassen"), icon: 'fitPage', run: () => setZoom('window') }
    : { label: tr("Ganze Seite"), icon: 'fitPage', disabled: zoom === 'page', run: () => setZoom('page') }
  const zoomMenu = (): MenuItem[] => [
    wholeItem,
    { label: tr("An Breite anpassen"), icon: 'fitWidth', run: () => setZoom('fit') },
    { label: tr("Originalgröße"), shortcut: shortcutLabel(bindings.actual), run: () => setZoom(1) },
    'separator',
    { label: tr("Vergrößern"), icon: 'zoomIn', shortcut: `${MOD}+`, run: () => zoomBy(1) },
    { label: tr("Verkleinern"), icon: 'zoomOut', shortcut: `${MOD}−`, run: () => zoomBy(-1) },
  ]
  const copyImage = async (page: Page, area?: Rect) => {
    try {
      await copyPng(pagePng(page, state.sources, state.fields, area))
      setAreaPage(undefined)
      toast(area ? tr("Bereich kopiert.") : tr("Bild kopiert."), true)
    } catch { toast(tr("Das Bild konnte nicht in die Zwischenablage kopiert werden.")) }
  }
  const mirror = async (id: string, direction: 'horizontal' | 'vertical') => {
    const page = pages.find((p) => p.id === id)
    if (!page || task) return
    setTask({ label: tr("Bild wird gespiegelt"), progress: null })
    try {
      const { mirroredImage } = await import('./components/photoPixels')
      dispatch({ type: 'adjustImage', pageId: id, source: await mirroredImage(page, state.sources, state.fields, direction) })
      if (page.annotations?.length) toast(tr("Markierungen sind jetzt Teil des Bildes."), true)
    } catch (e) {
      console.warn(e)
      toast(tr("Das Bild konnte nicht verarbeitet werden. Versuche ein kleineres Bild."))
    } finally { setTask(null) }
  }
  const mirrorItems = (id: string): MenuItem[] => [
    { label: tr("Horizontal spiegeln"), icon: 'mirrorX', run: () => void mirror(id, 'horizontal') },
    { label: tr("Vertikal spiegeln"), icon: 'mirrorY', run: () => void mirror(id, 'vertical') },
  ]
  const imageMenu = (id: string, text: string): MenuItem[] => {
    const page = pages.find((p) => p.id === id)
    if (!page) return []
    const editable = !quick && !focus
    return [
      ...(text ? [{ label: tr("Text kopieren"), icon: 'text' as const, run: () => copyText(text) }] : []),
      { label: tr("Bild kopieren"), icon: 'duplicate', shortcut: MOD + 'C', run: () => void copyImage(page) },
      ...(editable ? [
        { label: tr("Bereich kopieren"), icon: 'square' as const, shortcut: shortcutLabel(bindings.area), run: () => startArea(id) },
        'separator' as const,
        { label: tr("Nach links drehen"), icon: 'rotateLeft' as const, shortcut: shortcutLabel(bindings.left), run: () => onHoveredPage(id, { type: 'rotate', delta: -90 }) },
        { label: tr("Nach rechts drehen"), icon: 'rotateRight' as const, shortcut: shortcutLabel(bindings.right), run: () => onHoveredPage(id, { type: 'rotate', delta: 90 }) },
        ...mirrorItems(id),
        { label: tr("Bild anpassen …"), icon: 'crop' as const, shortcut: shortcutLabel(bindings.crop), run: () => setPhotoId(id) },
      ] : []),
      'separator',
      { label: tr("Vergrößern"), icon: 'zoomIn', shortcut: `${MOD}+`, disabled: !zoomStep(1), run: () => zoomBy(1) },
      { label: tr("Verkleinern"), icon: 'zoomOut', shortcut: `${MOD}−`, disabled: !zoomStep(-1), run: () => zoomBy(-1) },
      wholeItem,
      { label: tr("Originalgröße"), shortcut: editable ? shortcutLabel(bindings.actual) : undefined, run: () => setZoom(1) },
      ...(!quick ? [
        'separator' as const,
        { label: focus ? tr("Fokus beenden") : tr("Fokusansicht"), icon: 'images' as const, shortcut: tr("Leertaste"), run: () => setFocus(!focus) },
        { label: tr("Drucken …"), icon: 'print' as const, shortcut: `${MOD}P`, run: print },
      ] : []),
      ...(editable ? [
        { label: tr("Kopie sichern …"), icon: 'export' as const, run: () => setExportMode('pdf') },
        'separator' as const,
        ...fileActions(folder?.current),
      ] : []),
    ]
  }
  const onPageMenu = (e: MouseEvent, id: string) => {
    const page = pages.find((p) => p.id === id)
    if (!page || state.sources[page.sourceId].kind !== 'image' || cropping || task ||
      (e.target as Element).closest('input, textarea, [contenteditable]')) return
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, kind: 'image', id, text: getSelection()?.toString().trim() ?? '' })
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
  const startArea = (id = state.current) => {
    if (!id) return
    const page = document.querySelectorAll('.viewer-page')[pages.findIndex((p) => p.id === id)]
    if (page && page.getBoundingClientRect().bottom < 100) page.scrollIntoView({ block: 'center' })
    setTool('select')
    setAreaPage(id)
    if (compact) setSidebarOpen(false)
    getSelection()?.removeAllRanges()
  }
  const trashFile = async (entry: FolderEntry) => {
    if (!folder || !entry.path || task || cropping || switching.current) return
    if (edited.has(entry)) return toast(tr("Die Datei hat einen Entwurf. Sichere und schließe ihn zuerst."))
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
      toast(tr("„") + entry.name + tr("“ wurde in den Papierkorb verschoben."), true)
    } catch { toast(tr("Die Datei konnte nicht in den Papierkorb verschoben werden.")) }
  }
  const copyText = (s: string) => void navigator.clipboard.writeText(s).then(() => toast(tr("Kopiert."),true)).catch(() => toast(tr("Kopieren fehlgeschlagen.")))
  const fileActions = (entry?: FolderEntry, context = false): MenuItem[] => {
    if (!entry || !folder || quick) return []
    const items: MenuItem[] = []
    if (context && entry !== folder.current) items.push({ label:tr("Anzeigen"), icon:'open', run:() => void showEntry({...folder,current:entry}) })
    if (context && entry === folder.current) items.push({ label:tr("Drucken …"), icon:'print', run:print })
    if (entry.path) items.push({ label: navigator.platform.startsWith('Mac') ? tr("Im Finder zeigen") : tr("Im Ordner zeigen"), icon:'open', run: () =>
      void import('@tauri-apps/plugin-opener').then(m => m.revealItemInDir(entry.path!)).catch(() => toast(tr("Ordner konnte nicht geöffnet werden."))) })
    items.push({ label:tr("Dateinamen kopieren"), icon:'duplicate', run:() => copyText(entry.name) })
    if (entry.path) items.push({ label:tr("Pfad kopieren"), icon:'duplicate', run:() => copyText(entry.path!) })
    if (isDesktop && isArchive(entry.name)) items.push({ label: tr("Entpacken nach …"), icon: 'export', disabled: !!task, run: () =>
      void (entry === folder.current && preview ? Promise.resolve(preview) : entry.load()).then((file) => unpack(file))
        .catch((e) => toast(e instanceof ImportError ? e.message : tr("„{0}“ konnte nicht entpackt werden.", entry.name))) })
    if (entry.path) items.push('separator', { label: tr("Datei in den Papierkorb …"), icon: 'trash', disabled: !!task || !!cropping || edited.has(entry), danger: true, run: () => void trashFile(entry) })
    return items
  }
  const toggleHighlights = () => {
    setEditNote(null)
    setInvoiceOpen(false)
    setHighlightsOpen((o) => !o)
  }
  const paletteItem: MenuItem={label:tr("Befehl suchen …"),icon:'search',shortcut:shortcutLabel(bindings.palette),run:()=>setPalette(true)}
  const documentActions = (): MenuItem[] => [
    paletteItem,
    {label:tr("Dokumente vergleichen …"),icon:'duplicate',run:()=>setComparing(true)},
    ...(inPlace ? [] : searchableItem),
    ...(readText && !redacted ? [{label:tr("Erkannten Text korrigieren …"), icon:'scanText' as const,run:()=>setCorrecting(true)}] : []),
    ...(source?.kind==='image' ? [{label:tr("Bild anpassen …"),icon:'crop' as const,shortcut:shortcutLabel(bindings.crop),run:()=>setPhotoId(pages[currentIndex].id)}, ...mirrorItems(pages[currentIndex].id)] : []),
    { label:tr("Von Anfang an präsentieren"), icon:'fitPage', shortcut:shortcutLabel(bindings.present), run:()=>setPresenting(0) },
    { label: tr("Markierungen und Notizen"), icon: 'marker', run: toggleHighlights },
    { label: tr("Digitale Signaturen …"), icon: 'signature', run: () => setCertificateOpen(true) },
    { label: source?.kind === 'image' ? tr("Bild kopieren") : tr("Seite als Bild kopieren"), icon: 'duplicate', shortcut: MOD + 'C', run: () => void copyImage(pages[currentIndex]) },
    'separator',
  ]
  const openSettings = () => setSettingsTab('general')
  const settingsItem: MenuItem = { label: tr("Einstellungen …"), icon: 'settings', shortcut: shortcutLabel(bindings.settings), run: openSettings }
  const previewMenu = (): MenuItem[] => {
    const actions = fileActions(folder?.current, true)
    const items: MenuItem[] = [paletteItem]
    if (preview && !previewError) {
      const type = previewType(preview.name)
      const sheets = /\.(xlsx|ods|xls|numbers)$/i.test(preview.name)
      const label = sheets ? tr("Tabellenblatt als PDF sichern …")
        : /\.(docx|odt|doc|pages)$/i.test(preview.name) ? tr("Text als PDF sichern …")
        : type === 'application/epub+zip' ? tr("Kapitel als PDF sichern …")
        : isArchive(preview.name) ? tr("Dateiliste als PDF sichern …")
        : /\.(cbz|cbr|djvu?)$/i.test(preview.name) ? tr("Aktuelle Seite als PDF sichern …")
        : type.startsWith('video/') ? tr("Aktuelles Bild als PDF sichern …")
        : type.startsWith('model/') ? tr("Ansicht als PDF sichern …")
        : tr("Als PDF sichern …")
      if (!type.startsWith('audio/')) {
        items.push({label, icon:'export', shortcut:MOD+'S', disabled:!!task, run:()=>void outputPrint(true)})
        if (sheets) items.push({label:tr("Alle sichtbaren Blätter als PDF sichern …"), icon:'export', disabled:!!task, run:()=>void outputPrint(true,true)})
      }
    }
    return [...items,...actions,'separator',settingsItem]
  }
  const documentMenu = (): MenuItem[] => [
    ...documentActions(),
    { label: tr("Fokusansicht"), shortcut: tr("Leertaste"), icon: 'fitPage', run: () => setFocus(true) },
    { label: tr("Drucken …"), icon: 'print', shortcut: `${MOD}P`, run: print },
    'separator',
    { label: combinedPicker ? tr("Datei oder Ordner öffnen …") : tr("Datei öffnen …"), icon: 'open', shortcut: `${MOD}O`, run: openNew },
    ...(!combinedPicker ? [{ label: tr("Ordner öffnen …"), icon: 'open' as const, run: openFolder }] : []),
    { label: tr("Dateien einfügen …"), icon: 'file', run: () => openFiles() },
    { label: tr("Leere Seite einfügen"), icon: 'blank', run: () => insertBlank() },
    'separator',
    { label: tr("Text erkennen …"), icon: 'scanText', disabled: !pages.length || reading, run: () => recognise(pages) },
    'separator',
    ...compatibility,
    ...fileActions(folder?.current),
    { label: tr("Dokument schließen"), icon: 'closeDocument', disabled: !pages.length, run: closeDocument },
    'separator',
    settingsItem,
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
      { label: tr("Im Dokument suchen"), icon: 'search' as const, run: () => setSearchOpen(true) },
      'separator' as const,
    ] : []),
    { label: tr("Widerrufen"), icon: 'undo', disabled: !canUndo, run: () => dispatch({ type: 'undo' }) },
    { label: tr("Wiederholen"), icon: 'redo', disabled: !canRedo, run: () => dispatch({ type: 'redo' }) },
    'separator',
    { label: tr("Dateien einfügen …"), icon: 'plus', run: () => openFiles() },
    { label: tr("Nach rechts drehen"), icon: 'rotateRight', disabled: !state.current, run: () => onVisiblePage({ type: 'rotate', delta: 90 }) },
    { label: tr("Nach links drehen"), icon: 'rotateLeft', disabled: !state.current, run: () => onVisiblePage({ type: 'rotate', delta: -90 }) },
    { label: tr("Duplizieren"), icon: 'duplicate', disabled: !state.current, run: () => onVisiblePage({ type: 'duplicate' }) },
    { label: tr("Text erkennen …"), icon: 'scanText', disabled: !state.current || reading, run: () => recognise(pages.filter((p) => p.id === state.current)) },
    { label: tr("Beschneiden …"), icon: 'crop', disabled: !state.current, run: () => state.current && beginCrop(state.current, [state.current]) },
    { label: tr("Leere Seite danach einfügen"), icon: 'blank', run: () => insertBlank(currentIndex + 1) },
    { label: tr("Seite löschen"), icon: 'trash', danger: true, run: () => onVisiblePage({ type: 'remove' }) },
    'separator',
    { label: tr("Vergrößern"), icon: 'zoomIn', run: () => zoomBy(1) },
    { label: tr("Verkleinern"), icon: 'zoomOut', run: () => zoomBy(-1) },
    wholeItem,
    { label: tr("An Breite anpassen"), icon: 'fitWidth', disabled: zoom === 'fit', run: () => setZoom('fit') },
    'separator',
    { label: tr("Drucken …"), icon: 'print', run: print },
    ...compatibility,
    ...fileActions(folder?.current),
    { label: tr("Dokument schließen"), icon: 'closeDocument', run: closeDocument },
    'separator',
    settingsItem,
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
      // Holding Delete after removing a highlight must never delete the page beneath it.
      if (e.repeat && (e.key === 'Backspace' || e.key === 'Delete')) return e.preventDefault()
      const key = e.key.toLowerCase()
      const run = (fn: () => void) => {
        e.preventDefault()
        fn()
      }
      if (!quick && !focus && !cropping && !e.defaultPrevented && !e.isComposing && !t.closest?.('input, textarea, select, [contenteditable]')) {
        const combo = chord(e)
        const command = combo && commandIds.find((id) => bindings[id] === combo)
        if (command && (pages.length || ['settings','sidebar','close','blank','palette'].includes(command))) {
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
      if (mod && pages.length && (key === '+' || key === '=')) return run(() => zoomBy(1))
      if (mod && pages.length && key === '-') return run(() => zoomBy(-1))
      if (quick || focus || (t.closest?.('.file-sidebar') && !mod)) return
      if (preview) {
        if (mod && key === 'p') return run(print)
        if (mod && key === 's') return run(() => void outputPrint(true))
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
      if (mod && key === 's') return run(() => void save())
      if (mod && key === 'p') return run(print)
      if (mod && key === 'a') return run(() => dispatch({ type: 'selectAll' }))
      if (!mod && (e.key === 'Backspace' || e.key === 'Delete') && has) return run(() => dispatch({ type: 'remove' }))
    }
    // Native media controls consume arrow keys before the event bubbles.
    const mediaKey = (e: globalThis.KeyboardEvent) => {
      if (!preview || document.querySelector('dialog[open]') || menu) return
      const player = document.querySelector<HTMLMediaElement>('.video-surface > video, .media-preview > audio')
      if (!player || (e.target as HTMLElement)?.closest?.('textarea,select,input:not([type=range]),[contenteditable],.playback-settings,.playback-options')) return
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
      return new File([f], tr("Eingefügt.") + f.type.split('/')[1], { type: f.type })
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
  useLayoutEffect(() => {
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
  const quitting=useRef(false)
  nativeCommand.current = (id) => {
    if (id==='request-exit') {
      if (quitting.current) return
      if (saving.current) return exitCancelled()
      quitting.current=true
      void (async()=>{
        const safe=recovery && persisting && await flushDrafts.current().catch(()=>false)
        if (!safe && !await confirmed(tr("Ungesicherte Änderungen gehen verloren. Trotzdem beenden?"))) return exitCancelled()
        const {invoke}=await import('@tauri-apps/api/core')
        await invoke('exit_after_flush')
      })().finally(()=>{quitting.current=false})
      return
    }
    if (document.querySelector('dialog[open]') || cropping || task) return
    setMenu(null)
    if (quick || focus) return
    if (id === 'close' && preview) return closeDocument()
    if (id === 'palette') return setPalette(true)
    if (id === 'settings') return openSettings()
    if (id === 'about' || id === 'help') return setSettingsTab('info')
    if (id === 'open') return openNew()
    if (id === 'insert' && pages.length) return openFiles()
    if (id === 'sidebar' && preview && folder) return toggleSidebar()
    if (preview && id === 'print') return print()
    if (preview && id === 'save') return void outputPrint(true)
    if (preview) return
    if (id === 'blank') return insertBlank()
    if (!pages.length) return
    switch (id) {
      case 'save': return void save()
      case 'export': return setExportMode('pdf')
      case 'split':
      case 'protect': return setExportMode(id)
      case 'print': return void print()
      case 'close': return closeDocument()
      case 'find': return searchOpen ? searchInput.current?.select() : setSearchOpen(true)
      case 'sidebar': return toggleSidebar()
      case 'markup': return setMarkupOpen((o) => !o)
      case 'present': return setPresenting(0)
      case 'presentHere': return setPresenting(Math.max(0,currentIndex))
      case 'actual': return setZoom(1)
      case 'page': return setZoom(photo ? 'window' : id)
      case 'fit': return setZoom(id)
      case 'left':
      case 'right': return dispatch({ type: 'rotate', delta: id === 'left' ? -90 : 90 })
      case 'crop': return startCrop()
      case 'ocr': return void recognise(pages)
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
        } else toast(tr("Wähle zuerst Text oder eine Hervorhebung aus."), true)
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
  const [waitingForFile, setWaitingForFile] = useState(quick && finderPath !== '')
  importRef.current = importFiles
  useLayoutEffect(() => {
    if (finderPath === undefined) return
    disposed.current = false
    return () => {
      disposed.current = true
      currentPassword.current?.answer(null)
    }
  }, [finderPath])
  useEffect(() => {
    if (!isDesktop) return
    let live = true
    const take = async () => {
      if (!live) return
      try {
        const files = finderPath ? [await entryForPath(finderPath).load()] : await takeOpenedFiles()
        if (live && files.length) {
          setWaitingForFile(false)
          importRef.current(files, pagesRef.current.length, true)
        }
      } catch (error) {
        if (live) {
          setWaitingForFile(false)
          toast(error instanceof ImportError ? error.message : tr("Keine Vorschau verfügbar."), true)
        }
      }
    }
    const files = finderPath === undefined ? onFilesOpened(take) : undefined
    if (files) void files.then(take)
    else if (finderPath && !finderPath.endsWith('/')) void take()
    const commands = import('@tauri-apps/api/event').then(({ listen }) =>
      listen<string>('document-command', ({ payload }) => nativeCommand.current(payload)),
    )
    return () => {
      live = false
      void files?.then((unlisten) => unlisten())
      void commands.then((unlisten) => unlisten())
    }
  }, [finderPath, toast])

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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setSidebarOpen(!compact && sidebarWanted(folder, pages.length)), [compact])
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
  // ImageIO provides an initial frame before the first paint. The decoded
  // document is authoritative for rotation, PDFs, slides and video tracks.
  const first = pages[0]
  const firstSource = first && state.sources[first.sourceId]
  useEffect(() => {
    if (!finderPath) return
    let live = true
    const fit = (width: number, height: number, media: 'photo' | 'video' | null) => {
      if (!(width > 0 && height > 0)) return
      void import('@tauri-apps/api/event').then(({ emit }) => {
        if (live) return emit('finder-aspect', [finderPath, width / height, media])
      })
    }
    const video = document.querySelector<HTMLVideoElement>('.video-surface > video')
    const measure = (event: Event) => {
      const element = event.target
      if (element instanceof HTMLVideoElement && element.matches('.video-surface > video')) {
        fit(element.videoWidth, element.videoHeight, 'video')
      }
    }
    if (firstSource) {
      const size = displayedSize(firstSource.pages[first.index], first)
      fit(size.width, size.height, firstSource.kind === 'image' && pages.length === 1 && fileType(finderPath).startsWith('image/') ? 'photo' : null)
    } else if (video) fit(video.videoWidth, video.videoHeight, 'video')
    document.addEventListener('loadedmetadata', measure, true)
    return () => { live = false; document.removeEventListener('loadedmetadata', measure, true) }
  }, [finderPath, firstSource, first, pages.length])
  const signatureCheck = useSignatureCheck(source?.signed ? source.bytes ?? undefined : undefined)
  const currentPage=pages[currentIndex]
  const readText=currentPage && (currentPage.correctedText ?? state.ocr[currentPage.sourceId]?.[currentPage.index])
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
        placeholder={tr("Suchen")}
        aria-label={tr("Im Dokument suchen ({0}F)", MOD)}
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
            ? hits.done && hits.query === q ? tr("Keine Treffer") : '…'
            : `${activeIndex + 1 || '–'} / ${hitOrder.length}${hits.done ? '' : '+'}`}
        </span>
      ) : null}
      {q && hits.done && hits.query === q && hits.scans.length && !reading ? (
        <button
          className="search-scan"
          title={tr("{0} ohne Text – Text erkennen …", hits.scans.length === 1 ? tr("Eine Seite ist ein Scan") : tr("{0} Seiten sind Scans", hits.scans.length))}
          aria-label={tr("Text auf Scans ohne Text erkennen")}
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
      {t.cancel ? <button className="task-cancel" onClick={t.cancel}>{tr("Abbrechen")}</button> : null}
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
      onPhoto={source?.kind==='image' && !cropping ? ()=>setPhotoId(pages[currentIndex].id) : undefined}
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
      onExportSignatures={() => download(new TextEncoder().encode(exportSignatures(signatures)), tr("Unterschriften.json"), 'application/json')}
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
  const saveSelection = compact && selecting && pagesOpen && has
  const canSave = inPlace && !saveSelection
  const saveLabel = saveSelection ? tr("Auswahl sichern") : redacted ? tr("Geschwärzt sichern") : isDesktop ? tr("Kopie sichern") : tr("Herunterladen")
  const pageLabel = source?.slideFormat ? tr("Folie {0} von {1}", currentIndex+1, pages.length) : pages.length === 1 && source?.kind === 'image' ? source.name.split('.').at(-1)?.toUpperCase() :
    count > 1 && (!compact || selecting) ? tr("{0} von {1} Seiten ausgewählt", count, pages.length) : tr("Seite {0} von {1}", currentIndex + 1, pages.length)
  const titleInput = (
    <input
      className="title-input"
      value={state.title}
      title={folder?.current.name ?? state.title}
      placeholder={tr("Unbenannt")}
      aria-label={tr("Dokumentname")}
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
      label={browsing ? tr("Dateien und Seiten ein-/ausblenden") : compact ? tr("Seitenübersicht") : tr("Seitenleiste ein-/ausblenden")}
      pressed={sidebarOpen} onClick={toggleSidebar} />
  )
  // Chromium keeps a clicked button focused, unlike WebKit. Space would press it again instead of changing the view.
  const releaseFocus = (e: MouseEvent) => { if (e.detail) (e.target as Element).closest('button')?.blur() }
  const sideTabs = browsing && (
    <div className="side-tabs" onClick={releaseFocus} role="group" aria-label={tr("Ansicht der Seitenleiste")}>
      <button aria-pressed={filesOpen} onClick={() => { setSideMode('files'); setSelecting(false) }}>
        <Icon name="open" width={14} />{tr("Dateien")}
      </button>
      <button aria-pressed={pagesOpen} disabled={empty} onClick={() => setSideMode('pages')}>
        <Icon name="pages" width={14} />{source?.slideFormat ? tr("Folien") : tr("Seiten")}
      </button>
    </div>
  )
  const finderFolder = finderPath?.endsWith('/')
  const finderName = finderPath !== undefined ? preview?.name ?? folder?.current.name ?? (finderPath.split('/').at(finderFolder ? -2 : -1) || tr("Schnellansicht")) : ''
  const finderSuffix = /\.[a-z0-9]{1,10}$/i.exec(finderName)?.[0] ?? ''
  const inlineInvoice = (browsing || preview) && invoice && invoice.kind === 'invoice'

  return (
    <PlacedPages value={placed}>
    <div className={`app${quick ? ' quick' : ''}${focus ? ' focus' : ''}`}
      onPointerMove={finderPath === undefined ? undefined : e => pointerAt(e.clientY)}
      onPointerLeave={finderPath === undefined ? undefined : () => pointerAt(null)}>
      <div className="chrome" onClick={releaseFocus}>
      {start && macWindow && <div className="start-drag-region" data-tauri-drag-region aria-hidden="true" />}
      {finderPath !== undefined ? (
        <header className="finder-title" data-tauri-drag-region="deep">
          <div className="finder-buttons">
            <button type="button" aria-label={tr("Schließen")} title={tr("Schließen")} onClick={() => void dismissPreview()}>
              <X size={14} strokeWidth={2.5} />
            </button>
            <button type="button" aria-label={tr("Vollbild")} title={tr("Vollbild")} onClick={async () => {
              const win = (await import('@tauri-apps/api/window')).getCurrentWindow()
              const full = !await win.isFullscreen()
              await win.setFullscreen(full)
              setFullscreen(full)
            }}>
              <Maximize2 size={12} strokeWidth={2.5} />
            </button>
          </div>
          <strong data-tauri-drag-region="deep" title={finderName}>
            <bdi data-tauri-drag-region>{finderName.slice(0, finderName.length - finderSuffix.length)}</bdi>{finderSuffix}
          </strong>
          <div className="finder-actions">
            {pages.length > 1 && <span data-tauri-drag-region>{currentIndex + 1} / {pages.length}</span>}
            {finderPath && !finderFolder && <button className="finder-open" aria-label={tr("In Lupia öffnen")} title={tr("In Lupia öffnen")}
              onClick={async e => {
                const button = e.currentTarget
                button.disabled = true
                try {
                  const { invoke } = await import('@tauri-apps/api/core')
                  await invoke('open_in_lupia', { path: finderPath })
                } catch {
                  button.disabled = false
                  toast(tr("„{0}“ konnte nicht geöffnet werden.", finderName))
                }
              }}>
              <ExternalLink size={13} aria-hidden="true"/><span>{tr("In Lupia öffnen")}</span>
            </button>}
          </div>
        </header>
      ) : !start && (
      <header data-tauri-drag-region={macWindow ? 'deep' : undefined}
        className={`toolbar${previewOnly ? ' preview-header' : ''}${compact ? ' is-compact' : ''}`}>
        {!quick && !focus && !searchOpen && <ToolButton icon="home" label={tr("Zur Startseite")}
          disabled={!!task || !!cropping} onClick={async () => {
            if (edited.size || recoverable) {
              if (!await confirmed(tr("Zur Startseite wechseln und ungesicherte Änderungen verwerfen?"))) return
              drafts.current.clear()
            }
            void closeDocument(true)
          }} />}
        {!focus && !searchOpen && folder?.parent && <>
          <button className="button is-quiet back-button" aria-label={/\.(eml|msg)$/i.test(folder.parent.file.name)?tr("Zurück zur E-Mail"):tr("Zurück zu ")+folder.parent.file.name} title={tr("Zurück zu ")+folder.parent.file.name}
            disabled={!!task || !!cropping} onClick={()=>closeDocument()}><ArrowLeft size={18}/><span>{folder.parent.file.name}</span></button>
          {!previewOnly && <ToolButton icon="print" label={isArchive(folder.parent.file.name) ? tr("Drucken …") : tr("Anhang drucken …")} onClick={print} />}
        </>}
        {(!searchOpen || previewOnly) && browsing && !quick && sidebarButton}
        {(!searchOpen || previewOnly) && navigation}
        {previewOnly ? (
          <>
            {!browsing && <strong>{preview?.name ?? folder?.current.name ?? (state.title || tr("Schnellansicht"))}</strong>}
            {!browsing && taskStatus}
            {preview && snippets.has(preview) && !focus && <select className="snippet-type" aria-label={tr("Textformat")}
              value={preview.name.split('.').at(-1)} onChange={e => void openSelection([snippet(preview, e.target.value as Format)])}>
              {Object.entries(formats).map(([type, label]) => <option value={type} key={type}>{label}</option>)}
            </select>}
            {!quick && !focus && preview && !previewError && <ToolButton icon="print" label={tr("Drucken …")} onClick={print} />}
            {!quick && !focus && inlineInvoice && <ToolButton icon="invoice" label={tr("Rechnungsdaten")} pressed={invoiceOpen} onClick={() => setInvoiceOpen(!invoiceOpen)} />}
            {!quick && !focus && <ToolButton icon="more" label={tr("Mehr")} onClick={(e) =>
              setMenu({ ...below(e.currentTarget.getBoundingClientRect()), kind: 'preview' })} />}
            {isDesktop && !quick && !focus && preview && !previewError && isArchive(preview.name) &&
              <button className="button is-primary export-button" disabled={!!task} aria-label={tr("Entpacken nach …")} title={tr("Entpacken nach …")}
                onClick={() => void unpack(preview)}><Icon name="export" width={16}/><span>{tr("Entpacken nach …")}</span></button>}
            <button className="button" onClick={() => quick ? void dismissPreview() : focus ? setFocus(false) : closeDocument()}>
              {focus ? tr("Fokus beenden") : tr("Schließen")}
            </button>
          </>
        ) : searchOpen ? (
          <>
            {searchField}
            <ToolButton icon="up" label={tr("Vorheriger Treffer")} disabled={!hitOrder.length} onClick={() => jump(-1)} />
            <ToolButton icon="down" label={tr("Nächster Treffer")} disabled={!hitOrder.length} onClick={() => jump(1)} />
            <button className="button is-quiet search-cancel" onClick={() => { setQuery(''); setSearchOpen(false) }}>
              <Icon name="check" width={15} />
              {tr("Fertig")}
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
              label={tr("Markierungen und Notizen")} pressed={highlightsOpen} onClick={toggleHighlights} />}
            {source?.signed && !smallFolder && <ToolButton icon="signature" label={tr("Digitale Signaturen prüfen")} onClick={() => setCertificateOpen(true)} />}
            {inlineInvoice && <ToolButton icon="invoice" label={tr("Rechnungsdaten")} pressed={invoiceOpen}
              onClick={() => setInvoiceOpen((open) => !open)} />}
            {!compact && !browsing && taskStatus}
            {!compact && (state.history.past.length > 1 || canRedo) && (
              <div className="toolbar-group">
                <ToolButton icon="undo" label={tr("Widerrufen ({0}Z)", MOD)} disabled={!canUndo} onClick={() => dispatch({ type: 'undo' })} />
                {canRedo && <ToolButton icon="redo" label={tr("Wiederholen (⇧{0}Z)", MOD)} onClick={() => dispatch({ type: 'redo' })} />}
              </div>
            )}
            {!compact && <div className="toolbar-group zoom-group" role="group" aria-label={tr("Zoom")}>
              <ToolButton icon="zoomOut" label={tr("Verkleinern")} disabled={!zoomStep(-1)} onClick={() => zoomBy(-1)} />
              <button className="button zoom-menu" aria-label={tr("Zoom und Ansicht")} aria-haspopup="menu"
                onClick={(e) => setMenu({ ...below(e.currentTarget.getBoundingClientRect()), kind: 'zoom' })}>
                {Math.round(scale * 100)} % <Icon name="down" width={13} />
              </button>
              <ToolButton icon="zoomIn" label={tr("Vergrößern")} disabled={!zoomStep(1)} onClick={() => zoomBy(1)} />
            </div>}
            {!smallFolder && <ToolButton icon="search" label={tr("Im Dokument suchen")} onClick={() => setSearchOpen(true)} />}
            <button className="tool markup-toggle" title={tr("Bearbeiten ") + shortcutLabel(bindings.markup)} aria-label={tr("Bearbeiten")}
              aria-pressed={markupOpen} onClick={() => setMarkupOpen((o) => !o)}>
              <Icon name="markup" /><span>{tr("Bearbeiten")}</span>
            </button>
            <ToolButton icon="more" label={tr("Mehr")} onClick={openDocumentMenu} />
            {source?.slideFormat && <button className="button is-primary present-button" aria-label={tr("Präsentieren")} title={tr("Ab dieser Folie präsentieren ") + shortcutLabel(bindings.presentHere)}
              onClick={()=>setPresenting(Math.max(0,currentIndex))}><Play size={15}/><span>{tr("Präsentieren")}</span></button>}
            {canSave ? (
              <div className="save-split" role="group" aria-label={tr("Datei sichern")}>
                <button className="button export-button" disabled={!!task || !recoverable} onClick={() => void save()}
                  title={recoverable ? tr("Änderungen in „{0}“ sichern ({1}S)", folder?.current.name, MOD) : tr("Keine ungesicherten Änderungen")}
                  aria-label={tr("Sichern")}>
                  {!recoverable && state.disk?.saved ? <Icon name="check" width={16}/> : <Save size={16}/>}
                  <span>{tr("Sichern")}</span>
                </button>
                <button className="button save-options" disabled={!!task} aria-label={tr("Weitere Speicheroptionen")}
                  title={tr("Kopie sichern und exportieren")} aria-expanded={menu?.kind === 'save'} aria-haspopup="menu"
                  onClick={e => setMenu({...below(e.currentTarget.getBoundingClientRect()),kind:'save'})}>
                  <ChevronDown size={14} strokeWidth={2.2}/>
                </button>
              </div>
            ) : (
              <button className={source?.slideFormat ? 'button export-button' : 'button is-primary export-button'} disabled={!!task}
                onClick={() => setExportMode(saveSelection ? 'selection' : 'pdf')} aria-haspopup="dialog" title={saveLabel}>
                <Icon name={isDesktop ? 'duplicate' : 'save'} width={16}/><span>{saveLabel}</span>
              </button>
            )}
          </>
        )}
      </header>
      )}
      {browsing && (task || readStatus) ? <div className="folder-progress">{taskStatus}</div> : null}
      {compact && !browsing && !empty && !previewOnly ? taskStatus : null}
      {markupOpen && !focus && !empty && !compact ? markupBar : null}
      {!quick && !focus && !inlineInvoice && invoice && <InvoiceBar file={invoice} open={invoiceOpen} onToggle={() => setInvoiceOpen((open) => !open)} />}
      {source?.signed && !quick && !focus && <SignatureWarning check={signatureCheck} open={()=>setCertificateOpen(true)}/>}
      {redacted && !focus ? (
        <div className="redaction-note" role="status">
          <Icon name="shield" width={16} />
          {tr("Nur die gesicherte Kopie ist geschwärzt.")} {hasInvoice ? tr("Die Rechnungs-XML wird entfernt. Original und Arbeitskopie bleiben ungeschwärzt.") : tr("Das Original und die Arbeitskopie enthalten weiterhin den vollständigen Text.")}
        </div>
      ) : null}
      </div>

      <CodeHints.Provider value={codeHints}>
      <main className={`workspace${dropping ? ' is-dropping' : ''}`} {...(quick || focus ? {} : dropHandlers)}>
        {isDesktop && folder?.current.path && !/\.log$/i.test(folder.current.name) &&
          <FileChanges key={previewId} path={folder.current.path} dirty={recoverable}
            reload={()=>void showEntry(folder)}/>}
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
        {finderFolder && finderPath ? <FolderPreview path={finderPath} name={finderName}/> : preview ? (
          previewError ? <p className="preview-message" role="alert">{previewError}</p> :
          <InvoicePreview remember={recovery && !quick} key={previewId} data={xmlInvoice?.kind === 'invoice' ? xmlInvoice.data : undefined}>
            <FilePreview onAttachment={openAttachment} archive={quick ? undefined : { open: openArchived, unpack, busy: !!task, access: archiveAccess }} file={preview} paused={paused} remember={recovery && !quick && !protectedFiles.has(preview)} />
          </InvoicePreview>
        ) : quick && empty ? (
          <p className="preview-message finder-status" role="status">{task || waitingForFile ? tr("Wird geladen …") : tr("Keine Vorschau verfügbar.")}</p>
        ) : empty ? (
          <EmptyState sessions={sessions} onRecent={isDesktop && recovery ? item=>{
            if (task || switching.current) return
            void reopenRecent(item).then(result=>result instanceof File ? openSelection([result]) : browse(result))
              .catch(()=>toast(tr("Der Eintrag ist nicht mehr verfügbar. Bitte öffne ihn erneut über „Öffnen …“.")))
          } : undefined} onOpen={() => openFiles(0)} onBlank={() => insertBlank(0)}
            onOptions={combinedPicker ? undefined : (anchor) => setMenu({ ...below(anchor), kind: 'open' })}
            onUndo={canUndo ? () => dispatch({ type: 'undo' }) : undefined}
            onRedo={canRedo ? () => dispatch({ type: 'redo' }) : undefined}
            status={taskStatus} shortcut={`${MOD}O`} onRestore={restore} onDiscard={discard} onSettings={openSettings} />
        ) : (
          <>
            {pagesOpen && compact ? (
              <aside className="pages-panel" aria-label={tr("Seitenübersicht")}>
                {sideTabs}
                <div className="pages-panel-head">
                  <strong>{selecting && count ? tr("{0} ausgewählt", count) : `${pages.length} ${pages.length === 1 ? tr("Seite") : tr("Seiten")}`}</strong>
                  <button
                    className="button is-quiet"
                    onClick={() => {
                      // Like in Photos: selecting starts from nothing, so a tap never unselects by surprise.
                      if (!selecting) dispatch({ type: 'selectNone' })
                      setSelecting(!selecting)
                    }}
                  >
                    {selecting ? tr("Fertig") : tr("Auswählen")}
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
              <aside className="sidebar" aria-label={tr("Seitenübersicht")} style={{ width: sidebarWidth }}>
                {sideTabs}
                <form className="page-nav" onSubmit={(e) => {
                  e.preventDefault()
                  const input = e.currentTarget.elements.namedItem('page') as HTMLInputElement
                  const page = pages[Number(input.value) - 1]
                  if (page) select(page.id, 'single')
                  input.blur()
                }}>
                  <label>{source?.slideFormat ? tr("Folie") : tr("Seite")} <input key={currentIndex} name="page" aria-label={source?.slideFormat ? tr("Gehe zu Folie") : tr("Gehe zu Seite")} defaultValue={currentIndex + 1}
                    inputMode="numeric" pattern="[0-9]+" onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => { e.currentTarget.value = String(currentIndex + 1) }} /></label> {tr("von")} {pages.length}
                  <ToolButton icon="bookmark" label={tr("Lesezeichen")} pressed={bookmarksOpen} onClick={() => setBookmarksOpen((o) => !o)} />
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
                    <Icon name="save" width={16} />{tr("Auswahl sichern")}
                  </button>
                ) : (
                  <button className="sidebar-fab" onClick={() => openFiles(pages.length)}>
                    <Icon name="plus" width={17} />{tr("Datei hinzufügen")}
                  </button>
                )}
                </>}
                <div className="sidebar-resize" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label={tr("Seitenleistenbreite")} />
              </aside>
            ) : null}
            {source?.drawing && !quick && !focus && <DrawingLayers key={currentPage.id+source.id} drawing={source.drawing}
              name={source.name} apply={next=>dispatch({type:'adjustImage',pageId:currentPage.id,source:next})}/>}
            {source?.designPreview && <span className="design-preview-label">
              {source.designPreview === 'pdf' ? tr("Eingebettetes PDF") :
                source.designPreview === 'merged' ? tr("Gesamtbild ohne Ebenen") : tr("Eingebettete Vorschau")}
            </span>}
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
              padding={finderPath !== undefined ? (pages.length === 1 ? 0 : 6) : compact ? 8 : 24}
              fillPreview={finderPath !== undefined}
              fitEach={compact}
              crop={cropping}
              onCrop={applyCrop}
              onCancelCrop={endCrop}
              onPlace={quick || focus ? undefined : place}
              onZoom={setZoom}
              onPageMenu={onPageMenu}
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
                  void download(invoice.xml, name, 'application/xml').catch(() => toast(tr("Die Rechnungs-XML konnte nicht gesichert werden.")))
                }} />
            ) : null}
        {dropping ? <div className="drop-hint">{empty ? tr("Loslassen zum Öffnen") : tr("Loslassen, um am Ende anzuhängen")}</div> : null}
      </main>
      </CodeHints.Provider>

      {compact && !quick && !focus && !empty ? (
        markupOpen ? (
          markupBar
        ) : pagesOpen && selecting ? (
          <BottomBar
            label={tr("Ausgewählte Seiten")}
            actions={[
              { icon: 'up', label: tr("Nach vorn"), disabled: !has, run: () => dispatch({ type: 'nudge', delta: -1 }) },
              { icon: 'down', label: tr("Nach hinten"), disabled: !has, run: () => dispatch({ type: 'nudge', delta: 1 }) },
              { icon: 'rotateRight', label: tr("Drehen"), disabled: !has, run: () => dispatch({ type: 'rotate', delta: 90 }) },
              { icon: 'duplicate', label: tr("Duplizieren"), disabled: !has, run: () => dispatch({ type: 'duplicate' }) },
              { icon: 'combine', label: tr("Auf A4"), disabled: !has, run: () => combine(selectedPages) },
              { icon: 'trash', label: tr("Löschen"), disabled: !has, danger: true, run: () => dispatch({ type: 'remove' }) },
            ]}
          />
        ) : null
      ) : null}

      <input
        ref={fileInput}
        type="file"
        accept={empty ? undefined : ACCEPT}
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
        {tr("Bereich aufziehen ·")} {MOD}{tr("C zum Kopieren")} <button className="button" onClick={() => setAreaPage(undefined)}>{tr("Abbrechen")}</button>
      </div>}
      {comparing && <CompareDialog pages={pages} sources={state.sources} fields={state.fields} title={state.title}
        start={currentIndex} close={()=>setComparing(false)}/>}
      {correcting && readText && <CorrectionDialog read={readText} save={text=>dispatch({type:'correctText',pageId:currentPage.id,text})} close={()=>setCorrecting(false)}/>}
      {palette && <CommandPalette close={()=>setPalette(false)} items={(pages.length ? [...documentMenu(),...commandIds.filter(id=>!['palette','ocr','settings','present','blank','close','notes','certificate'].includes(id)).map(id=>({
          label:translateLabel(commands[id][0]),shortcut:shortcutLabel(bindings[id]),run:()=>nativeCommand.current(id)
        })),{label:tr("Sichern"),shortcut:MOD+'S',run:()=>void save()},...saveMenu()] :
          [{label:tr("Öffnen …"),shortcut:MOD+'O',run:openNew},...(preview ? previewMenu() : [settingsItem,{label:tr("Leeres Dokument"),run:()=>insertBlank(0)}])]).filter(item=>item!==paletteItem)}/>}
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
            toast(added.length ? tr("{0} importiert.", added.length === 1 ? tr("Eine Unterschrift") : tr("{0} Unterschriften", added.length)) : tr("Diese Unterschriften sind schon vorhanden."), true)
          } catch (err) {
            toast(err instanceof SignatureFileError ? err.message : tr("Die Unterschriften konnten nicht gelesen werden."))
          }
        }}
      />

      {presenting !== undefined && !empty && <Presentation pages={pages} index={presenting} sources={state.sources} fields={state.fields}
        close={i=>{setPresenting(undefined);dispatch({type:'scrolledTo',id:pages[i].id});setScrollRequest(n=>n+1)}}/>}
      {proof && <PrintDialog source={proof} onClose={()=>setProof(undefined)} />}
      {certificateOpen && !empty && <CertificateDialog
        key={source?.id} check={signatureCheck} signed={!!source?.signed}
        changed={!originalPdf(pages, state.sources, state.fields) && (hasInvoice || pages.some((p) => state.sources[p.sourceId].signed))}
        prepare={async () => originalPdf(pages, state.sources, state.fields) ??
          (await import('./pdf/export')).buildPdf(pages, state.sources, state.title, undefined, { fields: state.fields, ocr: state.ocr, flatten: redacted, keepText: true })}
        save={(bytes) => download(bytes, (state.title || tr("Dokument")) + tr(" – signiert.pdf"))}
        onClose={() => setCertificateOpen(false)} />}
      {photoPage && <PhotoEditor key={photoPage.id} page={photoPage} sources={state.sources} fields={state.fields}
        onClose={()=>setPhotoId(undefined)} onApply={image=>{
          dispatch({type:'adjustImage',pageId:photoPage.id,source:image})
          setPhotoId(undefined)
          setAreaPage(undefined)
          setTool('select')
          setZoom('page')
        }}/>}
      {exportMode && !empty ? (
        <ExportDialog mode={exportMode} source={pages[0]?.correctedText ? undefined : source}
          notice={saveError}
          count={pages.length} selected={pages.flatMap((p, i) => selection.has(p.id) ? [i + 1] : [])}
          redacted={redacted}
          invoiceStatus={(numbers) => {
            if (!hasInvoice) return
            const list = numbers.map((n) => pages[n - 1])
            if (!containsInvoice(list, state.sources)) return
            return !redacted && originalInvoice(list, state.sources, state.fields) ? 'original' : 'edited'
          }}
          onClose={() => {setSaveError(''); setExportMode(null)}}
          onSave={(request) => {
            setSaveError('')
            setExportMode(null)
            const suffix = request.numbers.length < pages.length ? tr(" – Auswahl") : ''
            void exportPdf(pages, suffix + (request.compress ? tr(" – klein") : ''), {}, request)
          }} />
      ) : null}
      {settingsTab && <SettingsDialog initialTab={settingsTab} bindings={bindings} onBindings={setBindings}
        onForgetPasswords={pdfPasswords.size ? () => pdfPasswords.clear() : undefined}
        recovery={recovery} onRecovery={changeRecovery} onClose={() => setSettingsTab(undefined)} />}
      {jbig2Warning ? (
        <Jbig2Dialog
          onAnswer={(save) => {
            setJbig2Warning(false)
            if (save) saveWithoutJbig2()
          }}
        />
      ) : null}

      {passwordRequest ? (
        <PasswordDialog key={passwordRequest.id} name={passwordRequest.name} wrong={passwordRequest.wrong} canRemember={passwordRequest.canRemember} onAnswer={passwordRequest.answer} />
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

      {menu ? <Menu x={menu.x} y={menu.y} items={menu.kind === 'save' ? saveMenu() : menu.kind === 'preview' ? previewMenu() : menu.kind === 'file' ? fileActions(menu.entry, true) : menu.kind === 'image' ? imageMenu(menu.id, menu.text) : menu.kind === 'open' ? openMenu() : menu.kind === 'zoom' ? zoomMenu() : menu.kind === 'page' ? pageMenu() : menu.kind === 'more' ? moreMenu() : menu.kind === 'gap' ? gapMenu(menu.at) : documentMenu()}
          onClose={() => setMenu(null)} /> : null}

      <div className="toasts" aria-live="polite">
        {isDesktop && !quick && !focus && !settingsTab && !presenting && <UpdateNotice open={openSettings}/>}
        {!!recognized && searchable && !task && !quick && (
          <div className="toast is-note ocr-notice">
            <div>
              <span>{recognized === 1 ? tr("Text auf einer Seite erkannt") : tr("Text auf {0} Seiten erkannt", recognized)}</span>
              <button className="toast-action" onClick={saveSearchable}>{tr("Durchsuchbare PDF sichern …")}</button>
            </div>
            <button aria-label={tr("Schließen")} onClick={dismissRecognition}><Icon name="close" width={14} height={14}/></button>
          </div>
        )}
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
            <button aria-label={tr("Schließen")} onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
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
