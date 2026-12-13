import { tr } from '../locale'
import Reader from '@kenjiuno/msgreader'
import PostalMime, { type Address } from 'postal-mime'

export interface Message {
  subject?: string
  from: string
  to: string
  cc: string
  bcc?: string
  replyTo?: string
  date?: string
  text?: string
  html?: string
  attachments: { name: string; bytes: Uint8Array; cid?: string; mime?: string }[]
}

function mailbox(name = '', address = '') {
  return name && address && name !== address ? name + ' <' + address + '>' : name || address
}
function address(a: Address): string {
  return a.group ? a.group.map(address).join(', ') : mailbox(a.name, a.address)
}

export function attachmentName(value?: string | null) {
  const name = value?.split(/[\\/]/).at(-1)?.replace(/[<>:"|?*\p{Cc}\p{Cf}]/gu, '_').trim().replace(/^[. ]+|[. ]+$/g, '')
  return name || tr("Anhang.bin")
}

function fileName(value?:string|null, mime?:string, nested=false) {
  const name = attachmentName(value)
  const extension = nested ? 'msg' : mime==='message/rfc822' ? 'eml' : mime==='application/pdf' ? 'pdf' : ''
  if (!extension || name.toLowerCase().endsWith('.'+extension)) return name
  return (name===tr("Anhang.bin") ? extension==='pdf' ? tr("Dokument") : tr("Nachricht") : name)+'.'+extension
}

export async function parseMessage({ name, data }: { name: string; data: ArrayBuffer }): Promise<Message> {
  if (/\.eml$/i.test(name)) {
    const mail = await PostalMime.parse(data, { forceRfc822Attachments: true, maxNestingDepth: 40 })
    const from = mail.from ?? mail.sender
    return {
      subject: mail.subject, date: mail.date, text: mail.text, html: mail.html,
      from: from ? address(from) : '', to: mail.to?.map(address).join(', ') ?? '', cc: mail.cc?.map(address).join(', ') ?? '',
      bcc: mail.bcc?.map(address).join(', '), replyTo: mail.replyTo?.map(address).join(', '),
      attachments: mail.attachments.map(({ filename, content, mimeType, contentId }) => ({
        cid: contentId, mime: mimeType,
        name: fileName(filename,mimeType), bytes: typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content),
      })),
    }
  }
  // Depending on the CommonJS wrapper the constructor is one level deeper.
  const MsgReader = (Reader as unknown as { default?: typeof Reader }).default ?? Reader
  const reader = new MsgReader(data)
  const mail = reader.getFileData()
  if (mail.error) throw new Error(mail.error)
  const recipients = (kind: string) => (mail.recipients ?? []).filter(r => (r.recipType ?? 'to') === kind)
    .map(r => mailbox(r.name, r.smtpAddress || r.email)).join(', ')
  let html = mail.bodyHtml
  if (!html && mail.html) {
    const charset = new TextDecoder().decode(mail.html.subarray(0, 2048)).match(/charset=["']?([\w-]+)/i)?.[1]
    try { html = new TextDecoder(charset).decode(mail.html) } catch { html = new TextDecoder().decode(mail.html) }
  }
  return {
    subject: mail.subject, date: mail.clientSubmitTime || mail.messageDeliveryTime, text: mail.body, html,
    from: mailbox(mail.senderName, mail.senderSmtpAddress || mail.senderEmail), to: recipients('to'), cc: recipients('cc'), bcc: recipients('bcc'),
    attachments: (mail.attachments ?? []).map(item => {
      const attachment = reader.getAttachment(item)
      return { cid: item.pidContentId, mime: item.attachMimeTag, name: fileName(attachment.fileName || item.fileName,item.attachMimeTag,item.innerMsgContent), bytes: attachment.content }
    }),
  }
}
