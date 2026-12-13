import { tr, useLanguage } from '../locale'
import { useMemo } from 'react'
import { hidden, maskToken } from '../model/privacy'
import { useSecretValue } from './SecretValue'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import dart from 'highlight.js/lib/languages/dart'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const languages = { bash, c, cpp, csharp, css, dart, go, ini, java, javascript, json, kotlin, php, python, ruby, rust, sql, swift, typescript, xml, yaml }
for (const [name, grammar] of Object.entries(languages)) hljs.registerLanguage(name, grammar)

export interface CodeProps { text:string; language:string; secrets?:Map<string,string> }

export default function Code({ text, language, secrets }: CodeProps) {
  const uiLanguage = useLanguage()
  const {inline,reveal} = useSecretValue()
  // Highlight.js escapes source text. Only generated tokens may become buttons.
  const content = useMemo(() => {
    let html = hljs.highlight(text, { language, ignoreIllegals: true }).value
    if (language === 'json') html = html.replace(/class="hljs-literal">(true|false|null)</g, 'class="hljs-literal json-$1">$1<')
    if (secrets?.size) html = html.replace(maskToken, key=>secrets.has(key)
      ? '<span class="secret-slot"><button type="button" class="secret-value" title="' + tr("Klicken zum Anzeigen und Kopieren") + '" aria-label="' + tr("Wert anzeigen") + '" data-key="'+key+'">'+hidden+'</button></span>' : key)
    return <code className="hljs" dangerouslySetInnerHTML={{__html:html}}/>
  }, [text, language, secrets, uiLanguage])
  return <><pre onClick={e=>{
    const button = (e.target as Element).closest<HTMLButtonElement>('button[data-key]')
    const value = secrets?.get(button?.dataset.key || '')
    if (button && value!==undefined) reveal(button,value)
  }}>{content}</pre>{inline}</>
}
