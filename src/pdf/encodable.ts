import { tr } from '../locale'
import { StandardFonts, type PDFDocument, type PDFFont } from 'pdf-lib'
import type { OcrPage } from '../model/ocr'

export class UnsupportedGlyph extends Error {
  constructor(ch:string) {
    super(tr("Das Zeichen „")+ch+tr("“ lässt sich mit den verfügbaren Schriften nicht als PDF sichern."))
    this.name='UnsupportedGlyph'
  }
}

async function unicode(doc:PDFDocument) {
  const [{default:fontkit},{default:data}]=await Promise.all([
    import('@pdf-lib/fontkit'),import('dejavu-fonts-ttf/ttf/DejaVuSans.ttf?inline'),
  ])
  doc.registerFontkit(fontkit)
  return doc.embedFont(data,{subset:true})
}

// Only embed a subset of the fallback font when the actual text needs it.
// pdf-lib silently maps missing custom glyphs to .notdef, so check coverage.
export function documentFonts(doc:PDFDocument) {
  let basic:Promise<PDFFont>|undefined, extended:Promise<PDFFont>|undefined
  let supported:Set<number>|undefined, fallback:Set<number>|undefined
  return async (text:string | OcrPage)=>{
    const font=await (basic??=doc.embedFont(StandardFonts.Helvetica))
    supported??=new Set(font.getCharacterSet())
    const chars=new Set((typeof text==='string'?text:text.lines.flatMap(l=>l.words.map(w=>w.text)).join(' ')).replace(/[\r\n]/g,''))
    for (const ch of chars) {
      if (supported.has(ch.codePointAt(0)!)) continue
      const extra=await (extended??=unicode(doc))
      fallback??=new Set(extra.getCharacterSet())
      for (const c of chars) if (!fallback.has(c.codePointAt(0)!)) throw new UnsupportedGlyph(c)
      return extra
    }
    return font
  }
}
