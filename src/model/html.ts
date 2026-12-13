import { tr } from '../locale'
import { parse, parseFragment, serialize, type DefaultTreeAdapterTypes } from 'parse5'

// Parse without a browser DOM so even speculative loads can't fetch local or remote URLs.
// The serialized copy runs in an opaque sandbox with a separate, restrictive CSP.
const blocked = new Set('script iframe frame frameset object embed applet link meta base portal template noscript noembed noframes'.split(' '))
const attributes = new Set('class id lang dir title style alt width height colspan rowspan scope span align bgcolor type value checked disabled selected open start reversed'.split(' '))

export function staticHtml(text: string, embedded?: ReadonlyMap<string, string>, originalColors = false, theme: 'light'|'dark'|'system' = 'system') {
  let imageBudget = 24 * 1024 * 1024
  const doc = parse(text)
  const clean = (parent: DefaultTreeAdapterTypes.ParentNode, depth: number) => {
    if (depth > 150) throw new Error(tr("HTML zu tief verschachtelt"))
    parent.childNodes = parent.childNodes.filter((child) => {
      if (!('tagName' in child)) return child.nodeName === '#text'
      if (blocked.has(child.tagName) || child.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false
      if (embedded && child.tagName === 'img') {
        const src = child.attrs.find(attr => attr.name === 'src')
        if (src && /^cid:/i.test(src.value)) {
          const image = embedded.get(src.value.slice(4))
          if (image && image.length <= imageBudget) {
            src.value = image
            imageBudget -= image.length
          }
        }
      }
      child.attrs = child.attrs.filter(({ name, value }) =>
        attributes.has(name) || (child.tagName === 'img' && name === 'src' && /^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(value)))
      clean(child, depth + 1)
      return true
    })
  }
  clean(doc, 0)
  const policy = "default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; img-src data:"
  const html = doc.childNodes.find((node) => 'tagName' in node && node.tagName === 'html')
  const head = html && 'tagName' in html && html.childNodes.find((node) => 'tagName' in node && node.tagName === 'head')
  if (!head || !('tagName' in head)) throw new Error(tr("HTML ohne Kopf"))
  const meta = parseFragment('<meta http-equiv="Content-Security-Policy" content="' + policy + '">').childNodes[0]
  if (embedded) head.childNodes.push(parseFragment(mailStyle(originalColors, theme)).childNodes[0])
  head.childNodes.unshift(meta)
  return '<!doctype html>' + serialize(doc)
}

// The isolated document cannot inherit the reader's typography or theme.
// Restrict the color adjustment to the screen, leaving embedded photos alone.
const mailStyle = (originalColors:boolean, theme:string) => `<style>
  html { color-scheme:light; background:#fff; color:#15233c; }
  body {
    box-sizing:border-box!important; width:100%!important; max-width:520px!important;
    margin:0!important; padding:18px 0 42px!important; overflow-wrap:anywhere;
    font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
  }
  body > :first-child { margin-top:0; }
  h1,h2,h3 { line-height:1.3; letter-spacing:-.02em; margin-bottom:.5em; }
  h1 { font-size:1.25em; }
  h2 { font-size:1.125em; }
  p { margin:0 0 1em; }
  img { max-width:100%; height:auto; }
  ${originalColors || theme === 'light' ? '' : darkMailStyle(theme === 'system')}
</style>`

const darkMailStyle = (system:boolean) => `
  @media screen${system ? ' and (prefers-color-scheme:dark)' : ''} {
    html { color-scheme:dark; background:#191e29!important; color:#eef3ff!important; }
    body, body * { background-color:transparent!important; color:inherit!important; }
    body blockquote { color:#a8b2c7!important; }
    body a { color:#91b9ff!important; }
  }`
