// Synthetic Outlook message with a real nested message storage and PDF stream.
import { readFileSync, writeFileSync } from 'node:fs'
import { burn } from '@kenjiuno/msgreader/lib/Burner.js'
import { TypeEnum } from '@kenjiuno/msgreader/lib/Reader.js'

const entries=[]
function folder(parent,name) {
  const entry={name,type:parent ? TypeEnum.DIRECTORY : TypeEnum.ROOT,children:[],length:0}
  parent?.children.push(entries.length)
  entries.push(entry)
  return entry
}
function property(parent,tag,value) {
  const bytes=Uint8Array.from(typeof value==='string' ? Buffer.from(value,'utf16le') : value)
  parent.children.push(entries.length)
  entries.push({name:'__substg1.0_'+tag,type:TypeEnum.DOCUMENT,length:bytes.length,binaryProvider:()=>bytes})
}
function message(parent,title,body) {
  property(parent,'0037001F',title)
  property(parent,'1000001F',body)
  property(parent,'0C1A001F','Lea Berger')
  property(parent,'0C1F001F','lea@example.org')
  return folder(parent,'__attach_version1.0_#00000000')
}
const root=folder(null,'Root Entry')
const nested=message(root,'Weiterleitung aus Outlook','Der ursprüngliche Reiseplan steckt in der angehängten Nachricht. Dort findet ihr auch das PDF.')
property(nested,'3001001F','Reiseplan')
const plan=folder(nested,'__substg1.0_3701000D')
const pdf=message(plan,'Reiseplan für den Mondsee','Hier ist der Plan für unseren Abend am See. Wir treffen uns um 18 Uhr am Steg.')
property(pdf,'3707001F','Am See.pdf')
property(pdf,'370E001F','application/pdf')
property(pdf,'37010102',readFileSync('Beispieldaten/01 Mondsee Querformat.pdf'))
writeFileSync('Beispieldaten/21b Weiterleitung.msg',burn(entries))
