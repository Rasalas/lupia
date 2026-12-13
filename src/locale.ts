import {useSyncExternalStore} from 'react'
export type Language='de'|'en'
const current=():Language=>localStorage.getItem('language')==='en'?'en':'de'
const subscribe=(update:()=>void)=>{
  window.addEventListener('languagechange',update)
  return ()=>window.removeEventListener('languagechange',update)
}
export function useLanguage() {return useSyncExternalStore(subscribe,current)}
export function chooseLanguage(language:Language) {
  localStorage.setItem('language',language)
  window.dispatchEvent(new Event('languagechange'))
}
