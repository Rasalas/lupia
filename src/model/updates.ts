import { gt, prerelease, rcompare, valid } from 'semver'

export function newestRelease(version:string, entries:{tag_name:string;draft?:boolean;prerelease?:boolean}[]) {
  const beta=!!prerelease(version)
  return entries.filter(r=>!r.draft && valid(r.tag_name) && (beta || (!r.prerelease && !prerelease(r.tag_name))) && gt(r.tag_name,version))
    .sort((a,b)=>rcompare(a.tag_name,b.tag_name))[0]?.tag_name
}
