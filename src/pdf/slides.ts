import { tr } from '../locale'
import { strFromU8, unzipSync } from 'fflate'
import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content } from 'pdfmake/interfaces'
import { ImportError } from './errors'

const all = (node: Element | Document | undefined, name:string) => Array.from(node?.getElementsByTagNameNS('*',name) ?? [])
const one = (node: Element | Document | undefined,name:string) => all(node,name)[0]
const attr = (node: Element | undefined,name:string) => Array.from(node?.attributes ?? []).find(a=>a.localName===name)?.value ?? ''
const point = (s:string) => {
  const num = parseFloat(s)
  const unit = /[a-z]+$/i.exec(s)?.[0]
  return num * (unit==='cm' ? 72/2.54 : unit==='mm' ? 72/25.4 : unit==='in' ? 72 : unit==='pt' ? 1 : unit==='px' ? .75 : 1/12700)
}
const colour = (el:Element|undefined) => {
  const value = attr(one(el,'srgbClr'),'val')
  return /^[\da-f]{6}$/i.test(value) ? '#'+value : undefined
}
function relationPath(base:string,path:string) {
  try {
    const url = new URL(path,'https://slides.invalid/'+base)
    return url.origin==='https://slides.invalid' ? decodeURIComponent(url.pathname.slice(1)) : ''
  } catch { return '' }
}

// Static slide import. Resolve only in-archive relationships, never external URLs,
// scripts, actions, macros or embedded executable objects.
export async function slidesPdf(file: File) {
  if (file.size>96*1024*1024) throw new ImportError(tr("Die Präsentation ist größer als 96 MiB."))
  if (/\.(ppt|key)$/i.test(file.name)) return textSlides(file)
  let budget=180*1024*1024
  const files=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:({name,originalSize})=>{
    if (!/\.(?:xml|rels|png|jpe?g)$/i.test(name)) return false
    if (originalSize>32*1024*1024 || (budget-=originalSize)<0) throw new ImportError(tr("Die entpackten Folien sind zu groß."))
    return true
  }})
  const xml=(name:string)=>{
    const text=files[name] ? strFromU8(files[name]) : '<empty/>'
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new ImportError(tr("Nicht unterstütztes Folien-XML."))
    return new DOMParser().parseFromString(text,'application/xml')
  }
  const rels=(path:string)=>{
    const rel=path.replace(/([^/]+)$/, '_rels/$1.rels')
    return new Map(all(xml(rel),'Relationship').filter(r=>attr(r,'TargetMode')!=='External').map(r=>[attr(r,'Id'),relationPath(path,attr(r,'Target'))]))
  }
  const odp=/\.odp$/i.test(file.name)
  const root=odp?'content.xml':'ppt/presentation.xml'
  const doc=xml(root)
  const styles=odp ? xml('styles.xml') : undefined
  const size=odp ? one(styles,'page-layout-properties') : one(doc,'sldSz')
  const named=new Map(odp ? [...all(styles,'style'),...all(doc,'style')].map(s=>[attr(s,'family')+':'+attr(s,'name'),s]) : [])
  const styleOf=(el:Element|undefined,family:string) => named.get(family+':'+attr(el,'style-name'))
  const fillOf=(el:Element,family:string) => {
    const props=one(styleOf(el,family),family+'-properties')
    const value=attr(props,'fill-color')
    return attr(props,'fill')!=='none' && /^#[a-f0-9]{6}$/i.test(value) ? value : undefined
  }
  const width=point(attr(size,odp?'page-width':'cx')) || 960
  const height=point(attr(size,odp?'page-height':'cy')) || 540
  const order=rels(root)
  const pages=odp ? all(one(doc,'presentation'),'page').map(slide=>({path:root,slide})) :
    all(doc,'sldId').map(item=>{
      const path=order.get(item.getAttribute('r:id') || '') || ''
      return {path,slide:xml(path).documentElement}
    })
  if (!pages.length || pages.length>400 || !(width>0 && width<10000 && height>0 && height<10000)) throw new ImportError(tr("Die Vorschau benötigt 1 bis 400 lesbare Folien."))
  const content: Content[]=[]
  const images: Record<string,string>={}
  for (const [i,{slide,path}] of pages.entries()) {
    const links=rels(path)
    const background=(odp ? fillOf(slide,'drawing-page') : colour(one(slide,'bg'))) || '#ffffff'
    content.push({canvas:[{type:'rect',x:0,y:0,w:width,h:height,color:background}],absolutePosition:{x:0,y:0},pageBreak:i?'before':undefined})
    const shapes=Array.from(slide.getElementsByTagName('*')).filter(n=>odp ? ['frame','custom-shape','rect'].includes(n.localName) && !n.closest('notes') : ['sp','pic','graphicFrame'].includes(n.localName))
    let flow=height*.07
    for (const shape of shapes) {
      const t=one(shape,'xfrm'), off=odp?shape:one(t,'off'), ext=odp?shape:one(t,'ext')
      const x=point(attr(off,'x')) || (off?0:width*.06)
      const y=point(attr(off,'y')) || (off?0:flow)
      const w=point(attr(ext,odp?'width':'cx')) || width*.88
      const h=point(attr(ext,odp?'height':'cy')) || height*.15
      if (![x,y,w,h].every(Number.isFinite) || w<=0 || h<=0) continue
      const fill=odp ? fillOf(shape,'graphic') : colour(one(one(shape,'spPr'),'solidFill'))
      if (fill) content.push({canvas:[{type:'rect',x:0,y:0,w,h,color:fill}],absolutePosition:{x,y}})
      const target=odp ? relationPath(root,attr(one(shape,'image'),'href')) : links.get(attr(one(shape,'blip'),'embed'))
      if (target && files[target] && /\.(?:png|jpe?g)$/i.test(target)) {
        const key='img-'+target
        if (!images[key]) {
          const bytes=files[target]
          let binary=''
          for (let k=0;k<bytes.length;k+=8192) binary+=String.fromCharCode(...bytes.subarray(k,k+8192))
          images[key]='data:image/'+(/png$/i.test(target)?'png':'jpeg')+';base64,'+btoa(binary)
        }
        content.push({image:key,fit:[w,h],absolutePosition:{x,y}})
      }
      const paragraphs=all(shape,'p')
      const text=paragraphs.map(p=>odp?p.textContent:all(p,'t').map(r=>r.textContent).join('')).join('\n').trim()
      if (!text) continue
      const first=one(shape,'rPr')
      const title=/title/i.test(attr(one(shape,'ph'),'type') || attr(shape,'class'))
      if (odp) {
        const stack = paragraphs.map(p=>{
          const style = one(styleOf(p,'paragraph'),'text-properties')
          const run = one(styleOf(one(p,'span'),'text'),'text-properties')
          const prop = (k:string)=>attr(run,k) || attr(style,k)
          const fontSize = Math.max(6,Math.min(96,point(prop('font-size')) || (title?32:18)))
          const color = /^#[a-f0-9]{6}$/i.test(prop('color')) ? prop('color') : '#17253a'
          return {text:p.textContent || ' ',fontSize,color,bold:title || prop('font-weight')==='bold',italics:prop('font-style')==='italic'}
        })
        content.push({absolutePosition:{x:x+4,y:y+2},columns:[{width:w,stack}]})
        flow=y+Math.max(h,stack.reduce((sum,p)=>sum+p.fontSize*1.25,0))+12
        continue
      }
      const fontSize=Math.max(6,Math.min(96,Number(attr(first,'sz'))/100 || (title?32:18)))
      const color=colour(first) || '#17253a'
      content.push({absolutePosition:{x:x+4,y:y+2},columns:[{width:w,text,fontSize,bold:title || attr(first,'b')==='1',color}]})
      flow=y+Math.max(h,fontSize*paragraphs.length*1.25)+12
    }
  }
  pdfMake.addVirtualFileSystem(fonts)
  pdfMake.setUrlAccessPolicy(()=>false)
  const data = await pdfMake.createPdf({pageSize:{width,height},pageMargins:0,content,images}).getBuffer()
  return new File([new Uint8Array(data)], file.name.replace(/\.[^.]+$/,'.pdf'),{type:'application/pdf'})
}

// Legacy PowerPoint and Keynote store their own text runs. Reflow them
// into a readable deck, excluding speaker notes and executable content.
async function textSlides(file: File) {
  const deck = await (await import('../model/readOffice')).readOffice(file)
  const content: Content[] = []
  if (deck.kind === 'cover') {
    const url = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(new Blob([deck.jpeg as BlobPart],{type:'image/jpeg'}))
    })
    content.push({image:url,fit:[864,390],alignment:'center'},
      {text:tr("Nur das eingebettete Vorschaubild ist verfügbar."),alignment:'center',margin:[0,14,0,0]})
  } else if (deck.kind === 'slides') {
    for (const [i,page] of deck.slides.entries()) {
      const [heading,...lines] = page
      const dense = page.join(' ').length > 500 || lines.length > 8
      content.push({text: heading || tr("Folie {0}",i+1), pageBreak:i?'before':undefined,
        fontSize:dense?24:34, bold:true, color:'#17345e', margin:[0,0,0,22]})
      for (const text of lines) content.push({text,fontSize:dense?15:21,lineHeight:1.13,margin:[0,0,0,10]})
    }
  } else throw Error()
  pdfMake.addVirtualFileSystem(fonts)
  pdfMake.setUrlAccessPolicy(()=>false)
  const data = await pdfMake.createPdf({pageSize:{width:960,height:540},pageMargins:48,content}).getBuffer()
  return new File([new Uint8Array(data)], file.name.replace(/\.[^.]+$/,'.pdf'),{type:'application/pdf'})
}
