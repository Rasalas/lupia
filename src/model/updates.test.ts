import {it,expect} from 'vitest'
import {newestRelease,updateDue} from './updates'
it('keeps test builds opt-in and prefers the final release over a beta',()=>{
  const entries=[{tag_name:'v0.5.0-beta.2'},{tag_name:'v0.5.0-beta.11'},{tag_name:'v9.0.1',draft:true},{tag_name:'daily'}]
  expect(newestRelease('0.4.0',entries)).toBeUndefined()
  expect(newestRelease('0.5.0-beta.1',entries)).toBe('v0.5.0-beta.11')
  expect(newestRelease('0.5.0-beta.11',[...entries,{tag_name:'v0.5.0'}])).toBe('v0.5.0')
})

it('only checks automatically once per day and recovers from clock changes',()=>{
  const now=1700000000000
  expect(updateDue(0,now)).toBe(true)
  expect(updateDue(now-86399999,now)).toBe(false)
  expect(updateDue(now-86400000,now)).toBe(true)
  expect(updateDue(now+10000,now)).toBe(true)
})
it('can leave the beta channel and ignores unrelated prereleases',()=>{
  const entries=[{tag_name:'v1.0.0'},{tag_name:'v1.1.0-beta.2',prerelease:true},{tag_name:'v2.0.0-rc.2',prerelease:true}]
  expect(newestRelease('1.0.0-beta.2',entries,false)).toBe('v1.0.0')
  expect(newestRelease('1.0.0',entries,true)).toBe('v1.1.0-beta.2')
})
