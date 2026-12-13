import { describe, expect, it } from 'vitest'
import english from './english.json'
import { resolveLanguage } from './locale'

describe('interface languages', () => {
  it('uses the primary language and falls back to English', () => {
    for (const tag of ['de', 'de-DE', 'de-AT', 'de-CH', 'DE_ch']) expect(resolveLanguage('system', tag)).toBe('de')
    for (const tag of ['en', 'en-GB', 'fr-FR', 'es', 'zh-Hant', 'dek', '']) expect(resolveLanguage('system', tag)).toBe('en')
    expect(resolveLanguage('en','de-AT')).toBe('en')
    expect(resolveLanguage('de','en-US')).toBe('de')
  })
  it('retains the arguments in every English message', () => {
    const slots = (text:string) => text.match(/\{\d+\}/g)?.sort() ?? []
    for (const [source, translation] of Object.entries(english)) {
      expect(translation.trim(),source).not.toBe('')
      expect(slots(translation),source).toEqual(slots(source))
    }
  })
})
