import { tr } from '../locale'
import { useReaderMarks } from './useReaderMarks'
import { useMagnify } from '../useMagnify'
import { createElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { unzipSync, strFromU8 } from 'fflate'
import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const allowed = new Set('a h1 h2 h3 h4 h5 h6 p br section div span em strong b i u sup sub ol ul li blockquote pre code figure figcaption hr dl dt dd table thead tbody tr th td'.split(' '))
function resolvePath(base: string, href: string) {
  try {
    const url = new URL(href, new URL(base, 'https://book.invalid/'))
    if (url.origin === 'https://book.invalid') return decodeURIComponent(url.pathname.slice(1))
  } catch { /* Invalid reference */ }
  return ''
}

async function readBook(file: File) {
  if (file.size > 96 * 1024 * 1024) throw new Error(tr("Das EPUB ist größer als 96 MiB."))
  const bytes = new Uint8Array(await file.arrayBuffer())
  let remaining = 160 * 1024 * 1024
  const files = unzipSync(bytes, { filter: ({ name, originalSize }) => {
    if (!/\.(?:xml|opf|ncx|x?html?|png|jpe?g|gif|webp|avif)$/i.test(name)) return false
    if (originalSize > 24 * 1024 * 1024 || (remaining -= originalSize) < 0) throw new Error(tr("Die entpackten Buchinhalte sind zu groß."))
    return true
  } })
  const xml = (path: string) => {
    const data = strFromU8(files[path])
    if (/<!ENTITY/i.test(data)) throw new Error()
    return new DOMParser().parseFromString(data, 'application/xml')
  }
  const opf = xml('META-INF/container.xml').getElementsByTagNameNS('*','rootfile')[0].getAttribute('full-path')!
  const book = xml(opf)
  const title = book.getElementsByTagNameNS('*','title')[0]?.textContent || file.name
  const items = new Map(Array.from(book.getElementsByTagNameNS('*','item')).map((item) =>
    [item.getAttribute('id')!, resolvePath(opf, item.getAttribute('href')!)]))
  const paths = Array.from(book.getElementsByTagNameNS('*','itemref')).map((item) => items.get(item.getAttribute('idref')!))
    .filter((path): path is string => !!path && !!files[path])
  if (!paths.length) throw new Error()
  const labels = new Map<string,string>()
  const nav = Array.from(book.getElementsByTagNameNS('*','item')).find((item) => item.getAttribute('properties')?.split(' ').includes('nav'))
  const toc = nav ? items.get(nav.getAttribute('id')!) : items.get(book.getElementsByTagNameNS('*','spine')[0]?.getAttribute('toc') ?? '')
  if (toc && files[toc]) {
    const doc = xml(toc)
    for (const link of Array.from(doc.getElementsByTagNameNS('*',nav ? 'a' : 'content'))) {
      const path = resolvePath(toc, link.getAttribute(nav ? 'href' : 'src') ?? '')
      const text = nav ? link.textContent : link.parentElement?.getElementsByTagNameNS('*','text')[0]?.textContent
      if (text?.trim() && !labels.has(path)) labels.set(path, text.trim())
    }
  }
  const chapters = paths.map((path, i) => {
    const text = strFromU8(files[path])
    const heading = /<(?:h[1-3]|title)\b[^>]*>([^<]{1,140})</i.exec(text)?.[1]
    return { path, label: labels.get(path) || heading || tr("Kapitel ") + (i + 1) }
  })
  const fingerprint = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const id = 'epub-' + Array.from(fingerprint.slice(0,12)).join('-')
  return { title, files, chapters, id }
}

type Book = Awaited<ReturnType<typeof readBook>>
function chapterContent(book: Book, index: number, jump: (i: number, hash: string) => void) {
  const path = book.chapters[index].path
  const doc = parse(strFromU8(book.files[path]))
  const urls: string[] = []
  const render = (node: Tree.ChildNode, key: number, depth: number): ReactNode => {
    if (node.nodeName === '#text' && 'value' in node) return node.value
    if (!('tagName' in node) || depth > 120 || ['head','script','style','iframe','object','template'].includes(node.tagName)) return null
    const attr = (name: string) => node.attrs.find((a) => a.name === name)?.value ?? ''
    if (node.tagName === 'img' || node.tagName === 'image') {
      const target = resolvePath(path, attr('src') || attr('href'))
      const mime = /\.(png|jpe?g|gif|webp|avif)$/i.exec(target)?.[1]
      if (!mime || !book.files[target]) return attr('alt')
      const url = URL.createObjectURL(new Blob([book.files[target] as BlobPart], { type: 'image/' + mime.toLowerCase().replace('jpg','jpeg') }))
      urls.push(url)
      return <img key={key} src={url} alt={attr('alt')} />
    }
    const children = node.childNodes.map((child,i) => render(child,i,depth+1))
    const props = { key, 'data-book-id': attr('id') || undefined }
    if (node.tagName === 'a') {
      const href = attr('href')
      const chapter = book.chapters.findIndex((c) => c.path === resolvePath(path, href))
      return chapter < 0 ? children : <a {...props} key={key} href="#" onClick={(e) => {
        e.preventDefault()
        jump(chapter, href.split('#')[1] ?? '')
      }}>{children}</a>
    }
    return createElement(allowed.has(node.tagName) ? node.tagName : 'div', props, ...children)
  }
  return { body: doc.childNodes.map((child,i) => render(child,i,0)), urls }
}

function Reader({ book, remember }: { book: Book; remember: boolean }) {
  const [location, setLocation] = useState(() => {
    const [index, top, size] = (remember ? localStorage.getItem(book.id) ?? '' : '').split(':').map(Number)
    return { index: book.chapters[index] ? index : 0, top: top || 0, size: size>=13 && size<=35 ? size : 19, hash: '', mark:undefined as number|undefined }
  })
  const { index } = location
  const [font, setFont] = useState(location.size)
  const scroll = useRef<HTMLDivElement>(null)
  useMagnify(scroll,k=>setFont(v=>Math.max(13,Math.min(35,v*k))))
  const article = useRef<HTMLDivElement>(null)
  const [loaded,setLoaded] = useState<{index:number;body:ReactNode}>()
  const content = loaded?.index===index ? loaded.body : null
  const go = (i: number,mark?:number,hash='') => setLocation(prev=>({ ...prev, index: i, top: 0, hash, mark }))
  const notes = useReaderMarks({article,scroll,content,chapter:index,chapters:book.chapters,
    storageKey:remember ? book.id+'-notes' : undefined,jump:go})
  useEffect(() => {
    const chapter = chapterContent(book,index,(i,hash) => go(i,undefined,hash))
    setLoaded({index,body:chapter.body})
    return () => chapter.urls.forEach((url) => URL.revokeObjectURL(url))
  }, [book,index])
  useLayoutEffect(() => {
    const el = scroll.current!
    const restore = () => {
      if (location.mark!==undefined) el.querySelector('mark[data-mark="'+location.mark+'"]')?.scrollIntoView({block:'center'})
      else if (location.hash) el.querySelector('[data-book-id="' + CSS.escape(location.hash) + '"]')?.scrollIntoView()
      else el.scrollTop = location.top
    }
    restore()
    let moved = false
    const loaded = () => { if (!moved) restore() }
    const user = () => { moved = true }
    el.addEventListener('load', loaded, true)
    el.addEventListener('wheel',user)
    return () => { el.removeEventListener('load',loaded,true); el.removeEventListener('wheel',user) }
  }, [content,location])
  useLayoutEffect(() => {
    if (!remember) return
    const el = scroll.current!
    const save = () => { try { if (localStorage.getItem('recovery') !== 'off') localStorage.setItem(book.id, index + ':' + el.scrollTop + ':' + font) } catch { /* Private mode */ } }
    window.addEventListener('pagehide',save)
    return () => { window.removeEventListener('pagehide',save); save() }
  }, [index, book, remember,font])
  return <div className="reading-area"><section className="book-preview">
    <div className="table-tools">
      <button className="tool" aria-label={tr("Vorheriges Kapitel")} disabled={!index} onClick={() => go(index-1)}><ChevronLeft size={16} /></button>
      <select aria-label={tr("Inhaltsverzeichnis")} value={index} onChange={(e) => go(Number(e.target.value))}>
        {book.chapters.map(({label},i) => <option key={i} value={i}>{i+1} · {label}</option>)}
      </select>
      <button className="tool" aria-label={tr("Nächstes Kapitel")} disabled={index === book.chapters.length-1} onClick={() => go(index+1)}><ChevronRight size={16} /></button>
      <span>{tr("Kapitel")} {index+1} {tr("von")} {book.chapters.length}</span>
      {notes.button}
      <button className="tool" aria-label={tr("Schrift verkleinern")} disabled={font <= 13} onClick={() => setFont(font-2)}>A−</button>
      <button className="tool" aria-label={tr("Schrift vergrößern")} disabled={font >= 35} onClick={() => setFont(font+2)}>A+</button>
    </div>
    <div ref={scroll} tabIndex={0} className="book-content">
      <article style={{ fontSize: font }}><small>{book.title}</small>
        <div ref={article} key={index} data-book-text onClickCapture={notes.click}>{content}</div>
        {index+1 < book.chapters.length && <button className="button" onClick={() => go(index+1)}>{tr("Weiterlesen →")}</button>}
      </article>
      {notes.actions}
    </div>
  </section>{notes.panel}</div>
}

export default function BookPreview({ file, remember }: { file: File; remember: boolean }) {
  const [book, setBook] = useState<Book>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void readBook(file).then((value) => { if (live) setBook(value) }).catch((e) => {
      if (live) setError(e instanceof Error && e.message.includes('MiB') ? e.message : tr("Das EPUB konnte nicht gelesen werden. Unterstützt werden DRM-freie Bücher."))
    })
    return () => { live = false }
  }, [file])
  if (!book) return <p className="preview-message">{error || tr("Buch wird geöffnet …")}</p>
  return <Reader book={book} remember={remember} />
}
