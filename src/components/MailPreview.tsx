import { useEffect, useMemo, useState } from 'react'
import { fileType } from '../model/folder'
import TextReader from './TextReader'
import { parse } from 'parse5'
import { Download, Paperclip } from 'lucide-react'
import type { Message } from '../model/mail'
import { download } from '../desktop'
import HtmlPreview from './HtmlPreview'

// Only resolve content IDs against raster images already present in this mail.
function embeddedImages(mail?: Message) {
  const images = new Map<string,string>()
  let remaining = 16 * 1024 * 1024
  for (const { bytes, cid, mime } of mail?.attachments ?? []) {
    if (!cid || !mime || !/^image\/(png|jpeg|gif|webp|avif)$/i.test(mime) || bytes.length > remaining) continue
    remaining -= bytes.length
    let data = ''
    for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i,i+8192))
    images.set(cid.replace(/^<|>$/g,''), 'data:' + mime + ';base64,' + btoa(data))
  }
  return images
}

// Extract text without creating a live browser document or loading resources.
function readingText(html:string) {
  const chunks:string[] = []
  function visit(parent:import('parse5').DefaultTreeAdapterTypes.ParentNode,depth:number) {
    if (depth>150) return
    for (const child of parent.childNodes) {
      if ('value' in child) chunks.push(child.value.replace(/\s+/g,' '))
      if (!('tagName' in child) || /^(head|script|style|template|iframe|noscript)$/i.test(child.tagName)) continue
      const block = /^(br|p|div|li|tr|h[1-6]|section)$/i.test(child.tagName)
      if (block) chunks.push('\n')
      visit(child,depth+1)
      if (block) chunks.push('\n')
      if (child.tagName==='td') chunks.push(' ')
    }
  }
  visit(parse(html),0)
  return chunks.join('').replace(/ *\n[ \n]*/g,'\n').trim()
}

export default function MailPreview({file,remember,onAttachment}: {file:File;remember:boolean;onAttachment:(file:File)=>void}) {
  const [message, setMessage] = useState<Message>()
  const embedded = useMemo(() => embeddedImages(message), [message])
  const [originalColors,setOriginalColors] = useState(false)
  const styled = useMemo(()=>message?.html && /<style\b|\bbgcolor\s*=|(?:color|background(?:-color)?)\s*:/i.test(message.html),[message])
  const [plain, setPlain] = useState(false)
  const body = useMemo(()=>message?.text?.trim() || (plain && message?.html ? readingText(message.html) : ''),[message,plain])
  const [error, setError] = useState('')
  useEffect(() => {
    if (file.size > 64 * 1024 * 1024) return setError('Die Nachricht ist größer als 64 MiB.')
    const worker = new Worker(new URL('../model/mail.worker.ts', import.meta.url), { type: 'module' })
    const finish = (mail?: Message) => {
      worker.terminate()
      clearTimeout(timer)
      if (mail) setMessage(mail)
      else setError('Die Nachricht konnte nicht gelesen werden.')
    }
    const timer = setTimeout(finish, 20000)
    worker.onmessage = ({ data }) => finish(data)
    worker.onerror = () => finish()
    void file.arrayBuffer().then(data => worker.postMessage({ name: file.name, data }, [data])).catch(() => finish())
    return () => { clearTimeout(timer); worker.terminate() }
  }, [file])
  if (!message) return <p className="preview-message">{error || 'Nachricht wird gelesen …'}</p>
  const date = Date.parse(message.date ?? '')
  return <section className="mail-preview" aria-label="E-Mail">
    <header>
      <h1>{message.subject || '(Ohne Betreff)'}</h1>
      <dl>
        {Object.entries({ Von: message.from, An: message.to, Cc: message.cc, Bcc:message.bcc, 'Antwort an':message.replyTo, Datum: isNaN(date) ? message.date : new Date(date).toLocaleString('de-DE') })
          .filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className="mail-files">
        {message.attachments.map(({ name, bytes }, i) => {
          const type = fileType(name)
          const save = () => void download(bytes, name, 'application/octet-stream').catch(() => setError('Anhang konnte nicht gesichert werden.'))
          const size = new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(bytes.length/1024)+' KiB'
          return <div key={i}>
            <button title={name+' · '+size} aria-label={name+(type ? ' öffnen' : ' sichern')}
              onClick={type ? ()=>onAttachment(new File([new Uint8Array(bytes)],name,{type})) : save}>
              {type ? <Paperclip size={14}/> : <Download size={14}/>}<span>{name}</span>
            </button>
            {type && <button title="Anhang sichern …" aria-label={name+' sichern'} onClick={save}><Download size={14}/></button>}
          </div>
        })}
        {message.html && <button className="button is-quiet" onClick={() => setPlain(!plain)}>{plain ? 'HTML' : 'Lesen und markieren'}</button>}
        {styled && !plain && <button className="button is-quiet mail-colors" aria-pressed={originalColors}
          onClick={()=>setOriginalColors(value=>!value)}>Originalfarben</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </header>
    {message.html && !plain ? <HtmlPreview text={message.html} embedded={embedded} originalColors={originalColors} /> : body ? <TextReader text={body} identity={JSON.stringify([message.from,message.date,message.subject])} markdown={false} clipped={false} remember={remember}/> : <p>Kein lesbarer Nachrichtentext.</p>}
  </section>
}
