import { marginPresets, papers, type Paper, type PrintSettings } from './print'

export interface PrintDefaults {
  paper:Paper
  orientation:PrintSettings['orientation']
  documents:keyof typeof marginPresets
  photos:keyof typeof marginPresets
  guides:boolean
  system:boolean
}
export const printDefaults:PrintDefaults={
  paper:'A4',orientation:'auto',documents:'none',photos:'narrow',guides:true,system:false,
}
export function readPrintDefaults():PrintDefaults {
  try {
    const value=JSON.parse(localStorage.getItem('printDefaults') ?? '{}')
    return {
      paper:Object.hasOwn(papers,value.paper)?value.paper:printDefaults.paper,
      orientation:['auto','portrait','landscape'].includes(value.orientation)?value.orientation:printDefaults.orientation,
      documents:Object.hasOwn(marginPresets,value.documents)?value.documents:printDefaults.documents,
      photos:Object.hasOwn(marginPresets,value.photos)?value.photos:printDefaults.photos,
      guides:value.guides!==false,
      system:value.system===true,
    }
  } catch { return printDefaults }
}
