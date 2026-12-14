import { tr, language } from '../locale'
import { strFromU8, unzipSync } from 'fflate'
import Papa from 'papaparse'

export type Sheet={name:string;text:string}
export type DocumentView={kind:'cover';jpeg:Uint8Array}|{kind:'document';text:string}|{kind:'sheets';sheets:Sheet[]}|{kind:'archive';excerpt?:string;entries:{name:string;size:number}[]}
const limit=()=>{throw new Error(tr("Die Datei ist für die Vorschau zu groß."))}
const elements=(parent:Element|Document,tag:string)=>Array.from(parent.getElementsByTagNameNS('*',tag))
function xml(bytes:Uint8Array) {
  if (!bytes) throw Error()
  const source=strFromU8(bytes)
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error()
  const doc=new DOMParser().parseFromString(source,'application/xml')
  if (elements(doc,'parsererror').length) throw Error()
  return doc
}
function attr(el:Element,key:string) {
  return Array.from(el.attributes).find(a=>a.localName===key)?.value ?? ''
}
function repeats(el:Element,key:string) {
  const count=Number(attr(el,key)||1)
  if (!Number.isSafeInteger(count) || count<1) throw Error()
  return count
}
export async function inspectDocument(file:File, signal?:AbortSignal):Promise<DocumentView> {
  if (file.size>64*1024*1024) limit()
  const entries:{name:string;size:number}[]=[]
  const ext=file.name.split('.').at(-1)!.toLowerCase()
  if (/^(gz|tgz|xz|txz|bz2|tbz2)$/.test(ext)) {
    const {decode}=await import('./decoder')
    const bytes=await decode<Uint8Array>(new Worker(new URL('./compressed.worker.ts',import.meta.url),{type:'module'}),file,signal)
    const name=file.name.replace(/\.t(gz|xz|bz2)$/i,'.tar.$1').replace(/\.[^.]+$/,'')
    if(/\.tar$/i.test(name)||String.fromCharCode(...bytes.slice(257,262))==='ustar')
      return inspectDocument(new File([bytes as BlobPart],'contents.tar'),signal)
    const text=new TextDecoder().decode(bytes.subarray(0,256*1024))
    return {kind:'archive',entries:[{name,size:bytes.length}],excerpt:/[\0\uFFFD]/.test(text)?undefined:text}
  }
  if (ext==='rar'||ext==='7z'||ext==='tar') {
    const entries=await (await import('./archive')).listArchive(file,signal)
    return {kind:'archive',entries}
  }
  if (['pages','numbers','doc','xls'].includes(ext)) {
    const data=await (await import('./readOffice')).readOffice(file,signal)
    if(data.kind==='slides') throw Error()
    return data
  }
  if (ext==='ics'||ext==='vcf') {
    if (file.size>2*1024*1024) limit()
    const labels:Record<string,string>={SUMMARY:tr("Termin"),DTSTART:tr("Beginn"),DTEND:tr("Ende"),DESCRIPTION:tr("Beschreibung"),
      LOCATION:tr("Ort"),ORGANIZER:tr("Organisation"),ATTENDEE:tr("Teilnahme"),FN:'Name',EMAIL:tr("E-Mail"),ORG:tr("Firma"),TEL:tr("Telefon"),
      TITLE:tr("Berufsbezeichnung"),ADR:tr("Adresse"),URL:'URL',NOTE:tr("Notiz"),BDAY:tr("Geburtstag")}
    const text=(await file.text()).replace(/\r?\n[ \t]/g,'').split(/\r?\n/).flatMap(line=>{
      const i=line.indexOf(':')
      if (i<0) return []
      const key=line.slice(0,i).split(';')[0].split('.').at(-1)!.toUpperCase()
      if (key==='BEGIN') return ['']
      if (!Object.hasOwn(labels,key)) return []
      let value=line.slice(i+1).replace(/\\n/gi,'\n').replace(/\\([,;\\])/g,'$1')
      if (key.startsWith('DT')) {
        const zone=/;TZID=([^;:]+)/i.exec(line.slice(0,i))?.[1]
        value=value.replace(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/,(_,y,m,d,h,min,s,z)=>
          (language()==='de' ? [d,m,y].join('.') : [y,m,d].join('-'))+(h?' '+h+':'+min+(s==='00'?'':':'+s):'')+(z?' UTC':zone?' '+zone:''))
      }
      return [labels[key]+'   '+value]
    }).join('\n').trim()
    if (!text) throw Error()
    return {kind:'document',text}
  }
  let remaining=16*1024*1024
  const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:({name,originalSize})=>{
    if (entries.length>=3000) limit()
    if (!name.endsWith('/')) entries.push({name,size:originalSize})
    if (ext==='zip'||!/^(word\/document|content|xl\/(sharedStrings|workbook|worksheets\/sheet\d+))\.xml$/.test(name) && name!=='xl/_rels/workbook.xml.rels') return false
    if ((remaining-=originalSize)<0) limit()
    return true
  }})
  if (ext==='zip') return {kind:'archive',entries}
  if (ext==='docx'||ext==='odt') {
    const doc=xml(files[ext==='docx'?'word/document.xml':'content.xml'])
    const paragraphs=elements(doc,'*').filter(el=>el.localName==='p'||el.localName==='h')
    const text=paragraphs.map(p=>ext==='docx'?elements(p,'t').map(t=>t.textContent).join(''):p.textContent).join('\n\n')
    if (!text.trim()) throw Error()
    return {kind:'document',text}
  }
  const sheets:Sheet[]=[]
  let cells=0,chars=0
  function add(rows:string[][],row:string[],count=1) {
    cells+=row.length*count
    chars+=row.reduce((n,value)=>n+value.length,0)*count
    if (cells>200000||chars>8e6||rows.length+count>25000) limit()
    for(let i=0;i<count;i++) rows.push(row)
  }
  function finish(rows:string[][],name:string) {
    sheets.push({name,text:Papa.unparse(rows,{delimiter:'\t'})})
  }
  if (ext==='xlsx') {
    const strings=files['xl/sharedStrings.xml'] ? elements(xml(files['xl/sharedStrings.xml']),'si').map(el=>el.textContent??'') : []
    const links=new Map(elements(xml(files['xl/_rels/workbook.xml.rels']),'Relationship').map(el=>[attr(el,'Id'),attr(el,'Target')]))
    for (const sheet of elements(xml(files['xl/workbook.xml']),'sheet')) {
      if (['hidden','veryHidden'].includes(attr(sheet,'state'))) continue
      const target=links.get(attr(sheet,'id'))||''
      const path=target.startsWith('/')?target.slice(1):'xl/'+target
      if (!files[path]) continue
      const rows:string[][]=[]
      for (const r of elements(xml(files[path]),'row')) {
        const row:string[]=[]
        for (const c of elements(r,'c')) {
          const ref=/^[A-Z]+/.exec(attr(c,'r'))?.[0]
          const index=ref?[...ref].reduce((i,ch)=>i*26+ch.charCodeAt(0)-64,0)-1:row.length
          if (index>1023) limit()
          while(row.length<index) row.push('')
          const value=elements(c,'v')[0]?.textContent??''
          const type=attr(c,'t')
          row[index]=type==='s'?strings[Number(value)]??'':type==='inlineStr'?elements(c,'is')[0]?.textContent??'':
            type==='b'?(value==='1'?'TRUE':'FALSE'):value|| (elements(c,'f').length?tr("[kein gespeicherter Wert]"):'')
        }
        if(row.length) add(rows,row)
      }
      finish(rows,attr(sheet,'name'))
    }
  } else {
    const doc=xml(files['content.xml'])
    const hiddenStyles=new Set(elements(doc,'table-properties')
      .filter(el=>['false','0'].includes(attr(el,'display')) && el.parentElement)
      .map(el=>attr(el.parentElement!,'name')))
    for(const table of elements(doc,'table')) {
      if (hiddenStyles.has(attr(table,'style-name')) || ['false','0'].includes(attr(table,'display'))) continue
      const rows:string[][]=[]
      for(const r of elements(table,'table-row')) {
        const row:string[]=[]
        let spaces=0
        for(const cell of Array.from(r.children).filter(c=>c.localName.endsWith('table-cell'))) {
          const value=elements(cell,'p').map(el=>el.textContent).join('\n')||attr(cell,'value')
          const repeat=repeats(cell,'number-columns-repeated')
          if (!value) {spaces+=repeat;continue}
          if (row.length+spaces+repeat>1024 || repeat*value.length>8e6) limit()
          row.push(...Array(spaces).fill(''),...Array(repeat).fill(value))
          spaces=0
        }
        if(row.length) add(rows,row,repeats(r,'number-rows-repeated'))
      }
      finish(rows,attr(table,'name'))
    }
  }
  if (!sheets.length) throw Error()
  return {kind:'sheets',sheets}
}
