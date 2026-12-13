import { gt, prerelease, rcompare, valid } from 'semver'

export function newestRelease(version:string, entries:{tag_name:string;draft?:boolean;prerelease?:boolean}[],beta=!!prerelease(version)) {
  return entries.filter(r=>!r.draft && valid(r.tag_name) && ((!r.prerelease && !prerelease(r.tag_name)) || (beta && /^v\d+\.\d+\.\d+-beta\.\d+$/.test(r.tag_name))) && gt(r.tag_name,version))
    .sort((a,b)=>rcompare(a.tag_name,b.tag_name))[0]?.tag_name
}

export function updateDue(last:number, now:number) {
  return !Number.isFinite(last) || last<=0 || last>now || now-last>=86_400_000
}
