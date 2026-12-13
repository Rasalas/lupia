import { displayedSize } from './crop'
import type { PageSize, Rect, Page, Source } from './types'

export const papers = {
  A0: [841,1189], A1: [594,841], A2: [420,594], A3: [297,420], A4: [210,297],
  A5: [148,210], A6: [105,148], A7: [74,105], B4: [250,353], B5: [176,250], B6: [125,176],
  Letter: [215.9,279.4], Legal: [215.9,355.6], Executive: [184.15,266.7], Tabloid: [279.4,431.8],
  '9 × 13 cm': [90,130], '10 × 15 cm': [100,150], '13 × 18 cm': [130,180], '15 × 20 cm': [150,200],
  '4 × 6 Zoll': [101.6,152.4], '5 × 7 Zoll': [127,177.8], '3 × 5 Zoll': [76.2,127],
  'Umschlag DL': [110,220], 'Umschlag C5': [162,229], 'Umschlag C6': [114,162], 'Umschlag #10': [104.775,241.3],
} as const
export type Paper = keyof typeof papers
export interface Margins {top:number;right:number;bottom:number;left:number}
export const marginPresets = {
  none: {label: "Ohne Rand", values:{top:0,right:0,bottom:0,left:0}},
  narrow: {label: "Schmal · 8 mm", values:{top:8,right:8,bottom:8,left:8}},
  punch: {label: "Zum Lochen · links 25 mm", values:{top:10,right:10,bottom:10,left:25}},
  notes: {label: "Notizrand · rechts 50 mm", values:{top:10,right:50,bottom:10,left:10}},
}
export function sheetMargins(settings:PrintSettings, sheet:number):Margins {
  const {top,right,bottom,left}=settings.margins
  const min=settings.marks ? 5 : 0
  const flip=settings.mirror && sheet%2===1
  return {top:Math.max(min,top),bottom:Math.max(min,bottom),
    left:Math.max(min,flip?right:left),right:Math.max(min,flip?left:right)}
}

export interface PrintSettings {
  paper: Paper
  orientation: 'auto' | 'portrait' | 'landscape'
  perSheet: number
  margins: Margins
  mirror?: boolean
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

export function printLayout(sizes: PageSize[], settings: PrintSettings, sheetOffset=0) {
  const { paper, orientation, perSheet, mode, marks } = settings
  const [short, long] = papers[paper]
  const margin = sheetMargins(settings,sheetOffset)
  const gap = marks ? 9 : 0
  const candidates = []
  for (const landscape of [false,true]) {
    if (orientation !== 'auto' && landscape !== (orientation === 'landscape')) continue
    const width = landscape ? long : short
    const height = landscape ? short : long
    for (let cols = 1; cols <= perSheet; cols++) {
      const rows = Math.ceil(perSheet/cols)
      const w = (width-margin.left-margin.right-gap*(cols-1))/cols
      const h = (height-margin.top-margin.bottom-gap*(rows-1))/rows
      if (w <= 1 || h <= 1) continue
      let score = 0
      let limited = false
      const slots = sizes.map((size,i) => {
        const sheet = Math.floor(i/perSheet)
        const left = sheetMargins(settings,sheetOffset+sheet).left
        const box: Rect = { x: left+(i%perSheet%cols)*(w+gap), y: margin.top+Math.floor(i%perSheet/cols)*(h+gap), w, h }
        const fit = Math.min(w/size.width,h/size.height)
        const fill = Math.max(w/size.width,h/size.height)
        const desired = mode === 'original' ? 25.4/72 : settings.width*10/size.width
        if ((mode === 'width' || mode === 'original') && desired > fit + 0.00001) limited = true
        const scale = mode === 'fill' ? fill : mode === 'width' || mode === 'original' ? Math.min(fit,desired) : fit
        const iw = size.width*scale
        const ih = size.height*scale
        const image = { x: box.x+(w-iw)/2, y: box.y+(h-ih)/2, w: iw, h: ih }
        score += size.width*size.height*(mode === 'original' || mode === 'width' ? scale*scale : fit*fit)
        return { box, image, sheet }
      })
      candidates.push({ width, height, margin, slots, score, limited })
    }
  }
  return candidates.sort((a,b) => Number(a.limited)-Number(b.limited) || b.score-a.score)[0]
}
