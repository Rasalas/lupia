import { displayedSize } from './crop'
import type { PageSize, Rect, Page, Source } from './types'

export const papers = { A4: [210,297], A5: [148,210], A3: [297,420], Letter: [215.9,279.4], '10 × 15 cm': [100,150] }
export type Paper = keyof typeof papers
export interface PrintSettings {
  paper: Paper
  orientation: 'auto' | 'portrait' | 'landscape'
  perSheet: number
  margin: number
  mode: 'original' | 'fit' | 'fill' | 'width'
  width: number
  marks: boolean
}

export function printSize(page: Page, source: Source) {
  const full = source.pages[page.index]
  const size = displayedSize(full, page)
  if (source.kind !== 'image') return size
  const factor = Math.min(1, (148*72/25.4)/Math.max(full.width,full.height))
  const sx = source.printSize ? source.printSize.width/full.width : factor
  const sy = source.printSize ? source.printSize.height/full.height : factor
  const swap = page.rotation % 180
  return { width: size.width*(swap ? sy : sx), height: size.height*(swap ? sx : sy) }
}

export function printLayout(sizes: PageSize[], settings: PrintSettings) {
  const { paper, orientation, perSheet, mode, marks } = settings
  const [short, long] = papers[paper]
  const margin = Math.max(marks ? 5 : 0, settings.margin)
  const gap = marks ? 9 : 0
  const candidates = []
  for (const landscape of [false,true]) {
    if (orientation !== 'auto' && landscape !== (orientation === 'landscape')) continue
    const width = landscape ? long : short
    const height = landscape ? short : long
    for (let cols = 1; cols <= perSheet; cols++) {
      const rows = Math.ceil(perSheet/cols)
      const w = (width-2*margin-gap*(cols-1))/cols
      const h = (height-2*margin-gap*(rows-1))/rows
      if (w <= 1 || h <= 1) continue
      let score = 0
      let limited = false
      const slots = sizes.map((size,i) => {
        const box: Rect = { x: margin+(i%perSheet%cols)*(w+gap), y: margin+Math.floor(i%perSheet/cols)*(h+gap), w, h }
        const fit = Math.min(w/size.width,h/size.height)
        const fill = Math.max(w/size.width,h/size.height)
        const desired = mode === 'original' ? 25.4/72 : settings.width*10/size.width
        if ((mode === 'width' || mode === 'original') && desired > fit + 0.00001) limited = true
        const scale = mode === 'fill' ? fill : mode === 'width' || mode === 'original' ? Math.min(fit,desired) : fit
        const iw = size.width*scale
        const ih = size.height*scale
        const image = { x: box.x+(w-iw)/2, y: box.y+(h-ih)/2, w: iw, h: ih }
        score += size.width*size.height*(mode === 'original' || mode === 'width' ? scale*scale : fit*fit)
        return { box, image, sheet: Math.floor(i/perSheet) }
      })
      candidates.push({ width, height, margin, slots, score, limited })
    }
  }
  return candidates.sort((a,b) => Number(a.limited)-Number(b.limited) || b.score-a.score)[0]
}
