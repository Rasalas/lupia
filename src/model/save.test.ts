import '../testGermanLocale'
import { describe, expect, it } from 'vitest'
import { initialState, pagesOf, reducer } from '../state'
import { directFormat, diskMatches, originalFormat, saveName } from './save'
import type { Source } from './types'

const image: Source = {id:'image',kind:'image',name:'See.JPEG',mime:'image/png',bytes:null,pages:[]}

describe('saving a copy', () => {
  it('uses the original image name even after rendering adjustments as PNG', () => {
    expect(originalFormat(image)).toBe('jpeg')
    expect(originalFormat({...image,name:'Scan.PNG'})).toBe('png')
    expect(originalFormat({...image,name:'Foto.HEIC'})).toBeUndefined()
    expect(originalFormat({...image,kind:'pdf',name:'Art.ai',designPreview:'pdf'})).toBeUndefined()
    expect(originalFormat({...image,name:'Photo.psd',designPreview:'merged'})).toBeUndefined()
    expect(originalFormat({...image,kind:'pdf',slideFormat:'odp'})).toBeUndefined()
  })
  it('distinguishes a copy from its source without stacking suffixes', () => {
    expect(saveName('Antrag','','.pdf')).toBe('Antrag – Kopie.pdf')
    expect(saveName('Antrag',' – geschützt','.pdf')).toBe('Antrag – geschützt.pdf')
    expect(saveName('Bild','',' – bearbeitet.jpeg')).toBe('Bild – bearbeitet.jpeg')
  })
})

describe('saving to disk', () => {
  function opened(source: Source) {
    const doc = reducer(initialState,{type:'import', sources:[{...source,pages:[{width:100,height:150}]}],before:null})
    const pages = pagesOf(doc)
    const disk = {path:'/tmp/'+source.name, title:doc.title, sourceId:source.id, pageId:pages[0].id, pages, fields:doc.fields, digest:'first'}
    return {...doc,disk}
  }
  it('keeps the save point separate from undo and ignores stale completions', () => {
    const start = opened(image)
    const edit = reducer(start,{type:'adjustImage',pageId:start.disk.pageId,source:{...image,id:'new'}})
    expect(directFormat(edit,start.disk.path,false)).toBe('jpeg')
    expect(diskMatches(edit)).toBe(false)
    const action = {type:'saved' as const, previous:start.disk,disk:{...start.disk,pages:pagesOf(edit),digest:'second',saved:true}}
    const saved = reducer(edit,action)
    expect(diskMatches(saved)).toBe(true)
    const undone = reducer(saved,{type:'undo'})
    expect(diskMatches(undone)).toBe(false)
    expect(diskMatches(reducer(undone,{type:'redo'}))).toBe(true)
    expect(reducer(undone,action)).toBe(undone)
  })
  it('limits direct saves to the actual input and excludes protected documents', () => {
    const pdf: Source = {...image,kind:'pdf',name:'A.pdf',mime:'application/pdf'}
    const doc = opened(pdf)
    expect(directFormat(doc,doc.disk.path,false)).toBe('pdf')
    expect(directFormat(doc,'/other/A.pdf',false)).toBeUndefined()
    expect(directFormat(doc,doc.disk.path,true)).toBeUndefined()
    expect(directFormat({...doc,title:'B'},doc.disk.path,false)).toBeUndefined()
    for(const flags of [{encrypted:true},{signed:true},{copyOnly:true}]) {
      expect(directFormat(opened({...pdf,...flags}),doc.disk.path,false)).toBeUndefined()
    }
  })
})
