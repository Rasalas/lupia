import {it,expect} from 'vitest'
import {newestRelease} from './updates'
it('keeps test builds opt-in and prefers the final release over a beta',()=>{
  const entries=[{tag_name:'v0.5.0-beta.2'},{tag_name:'v0.5.0-beta.11'},{tag_name:'v9.0.1',draft:true},{tag_name:'daily'}]
  expect(newestRelease('0.4.0',entries)).toBeUndefined()
  expect(newestRelease('0.5.0-beta.1',entries)).toBe('v0.5.0-beta.11')
  expect(newestRelease('0.5.0-beta.11',[...entries,{tag_name:'v0.5.0'}])).toBe('v0.5.0')
})
