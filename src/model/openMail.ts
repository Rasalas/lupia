import { tr } from '../locale'
import type { Message } from './mail'

export type Attachment = Message['attachments'][number]
export const openMessages = new WeakMap<File,Message>()

export function readMessage(file: File, signal?:AbortSignal): Promise<Message> {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(new URL('./mail.worker.ts', import.meta.url), { type: 'module' })
    const cancel = () => finish()
    const finish = (mail?:Message) => {
      clearTimeout(timer)
      worker.terminate()
      signal?.removeEventListener('abort',cancel)
      if (mail) resolve(mail)
      else reject(new Error(tr("Nachricht konnte nicht gelesen werden.")))
    }
    const timer = setTimeout(cancel,20000)
    signal?.addEventListener('abort',cancel)
    worker.onmessage = ({data})=>finish(data)
    worker.onerror = cancel
    void file.arrayBuffer().then(data=>{
      if (!signal?.aborted) worker.postMessage({name:file.name,data},[data])
    }).catch(cancel)
  })
}

// Only resolve content IDs against raster images already present in this mail.
export function embeddedImages(mail?: Message) {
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
