import type { Paper } from './print'

export interface Capabilities {
  PageSize?: string[]
  Duplex?: string[]
  ColorModel?: string[]
  cupsPrintQuality?: string[]
  InputSlot?: string[]
  MediaType?: string[]
}

const mediaNames: Partial<Record<Paper,string[]>> = {
  B4:['ISOB4'], B5:['ISOB5'], B6:['ISOB6'], Tabloid:['Tabloid','11x17'],
  '9 × 13 cm':['9x13cm'], '10 × 15 cm':['10x15cm','100x150mm'], '13 × 18 cm':['13x18cm'],
  '15 × 20 cm':['15x20cm'], '4 × 6 Zoll':['4x6'], '5 × 7 Zoll':['5x7'], '3 × 5 Zoll':['3x5'],
  'Umschlag DL':['EnvDL'], 'Umschlag C5':['EnvC5'], 'Umschlag C6':['EnvC6'], 'Umschlag #10':['Env10'],
}
export const choices = (values?:string[]) => values?.map(v=>v.replace(/^\*/,'')) ?? []
export const primary = (values?:string[]) => values?.find(v=>v.startsWith('*'))?.slice(1) ?? values?.[0] ?? ''
export function mediaFor(paper:Paper, caps:Capabilities) {
  const available=choices(caps.PageSize)
  const names=mediaNames[paper] ?? [paper]
  const match=available.find(v=>names.includes(v))
  if (match) return match
  return available.length ? undefined : names[0]
}
export const sides: Record<string,string> = {
  None:'one-sided', DuplexNoTumble:'two-sided-long-edge', DuplexTumble:'two-sided-short-edge',
}
export const optionLabel: Record<string,string> = {
  None: "Einseitig", DuplexNoTumble: "Beidseitig · lange Kante", DuplexTumble: "Beidseitig · kurze Kante",
  Gray: "Graustufen", Grayscale: "Graustufen", Black: "Schwarz", RGB: "Farbe", CMYK: "Farbe", Color: "Farbe",
  auto: "Automatisch", 'by-pass-tray': "Mehrzweckfach", 'tray-1': "Fach 1", 'tray-2': "Fach 2", any: "Automatisch",
  stationery: "Normalpapier", 'stationery-lightweight': "Dünnes Papier", 'stationery-heavyweight': "Dickes Papier",
  'stationery-bond': "Briefpapier", envelope: "Umschlag", 'envelope-heavyweight': "Dicker Umschlag",
  'envelope-lightweight': "Dünner Umschlag", labels: "Etiketten", 'photographic-glossy': "Glanzpapier",
  'com.brother.thicker': "Extradickes Papier", 'com.brother.recycled': "Recyclingpapier",
  Draft: "Entwurf", Normal:'Normal', High: "Hoch", Auto: "Automatisch", Plain: "Normalpapier", Tray1: "Fach 1", Tray2: "Fach 2", Manual: "Manuell",
}
export interface DirectJob {
  printer:string
  copies:number
  options:Record<string,string>
}
