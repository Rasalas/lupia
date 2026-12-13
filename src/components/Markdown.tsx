import { translateLabel, tr } from '../locale'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Root, Element } from 'hast'
import { parse } from 'yaml'
import { sensitive, hidden } from '../model/privacy'

const embedded = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i
const labels: Record<string,string> = {
  important: "Wichtig", tip: "Tipp", warning: "Warnung", caution: "Vorsicht", note: "Hinweis",
  info: 'Info', danger: "Gefahr", example: "Beispiel", question: "Frage", success: "Erfolg", todo: "Aufgabe",
}

// Work on parsed blockquotes so examples inside code fences stay literal.
function callouts() {
  return (root: Root) => {
    const visit = (node: Root | Element) => {
      if ('tagName' in node && node.tagName === 'blockquote') {
        const first = node.children.find(n => n.type === 'element')
        const text = first?.type === 'element' && first.children[0]
        if (text && text.type === 'text') {
          const match = /^\[!([a-z]+)\][+-]?\s*/i.exec(text.value)
          const type = match?.[1].toLowerCase()
          if (match && type && Object.hasOwn(labels,type)) {
            text.value = text.value.slice(match[0].length)
            node.properties.className = ['callout', 'callout-'+type]
            node.children.unshift({ type:'element', tagName:'strong', properties: {}, children: [{type:'text',value:translateLabel(labels[type])}] })
          }
        }
      }
      for (const child of node.children) if (child.type === 'element') visit(child)
    }
    visit(root)
  }
}

function frontmatter(text: string) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)
  if (match && match[1].length < 32000) {
    try {
      const data = parse(match[1], { schema:'core', maxAliasCount: 0, logLevel:'silent' })
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const properties = Object.entries(data).map(([name,value]) => ({
          name, value: sensitive(name) ? hidden : typeof value === 'string' ? value : JSON.stringify(value, (k,v) => sensitive(k) ? hidden : v),
        }))
        return { body: text.slice(match[0].length), properties }
      }
    } catch { /* Preserve unrecognised Markdown verbatim. */ }
  }
  return { body:text, properties:[] }
}

export default function Markdown({ text }: { text: string }) {
  const { body, properties } = frontmatter(text)
  return <>
    {properties.length > 0 && <details className="frontmatter">
      <summary>{tr("Dokumentinfos ·")} {properties.length}</summary>
      <dl>{properties.map(({name,value}) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </details>}
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[callouts]} skipHtml
      urlTransform={(url, attr) => attr === 'src' && embedded.test(url) ? url : defaultUrlTransform(url)}
      components={{
        img: ({ alt, src }) => src && embedded.test(src) ? <img src={src} alt={alt} /> : <em>{alt || tr("Bild")}</em>,
        a: ({ children, href }) => <span className="md-link" title={href}>{children}</span>,
      }}>{body}</ReactMarkdown>
  </>
}
