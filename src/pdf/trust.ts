import { BasicConstraints, Certificate, CertificateChainValidationEngine } from 'pkijs'
import { member, purpose, usage, type Evidence, type Member } from './revocation'

export type Trust = {
  chain: 'system' | 'local' | 'untrusted' | 'self' | 'unknown' | 'invalid'
  from: number
  until: number
  issuer: string
  root?: string
  recheckAt?: number
  members: Member[]
}

function label(subject: Certificate['subject']) {
  const values = subject.typesAndValues
  const attr = values.find(v=>v.type === '2.5.4.3') ?? values.find(v=>v.type === '2.5.4.10')
  return String(attr?.value.valueBlock.value ?? '').replace(/[\p{Cc}\p{Cf}]/gu,'').trim()
}

export async function identity(cert: Certificate) {
  const hash = await crypto.subtle.digest('SHA-256', cert.toSchema().toBER(false))
  const fingerprint = Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('').toUpperCase()
  return { name:label(cert.subject), fingerprint }
}

function constraints(cert: Certificate) {
  const value = cert.extensions?.find(ext=>ext.extnID==='2.5.29.19')?.parsedValue
  return value instanceof BasicConstraints ? value : undefined
}

function authority(cert: Certificate, below: number) {
  const basic = constraints(cert)
  return basic?.cA && usage(cert,4) && (basic.pathLenConstraint === undefined ||
    (typeof basic.pathLenConstraint === 'number' && basic.pathLenConstraint >= below))
}

function supportsSigning(cert: Certificate) {
  const extensions = cert.extensions ?? []
  return purpose(cert,'1.3.6.1.5.5.7.3.36') &&
    extensions.every(e=>!e.critical || !!e.parsedValue) &&
    new Set(extensions.map(e=>e.extnID)).size === extensions.length
}

export async function readRoot(file: File) {
  if (!file.size || file.size > 32768) throw Error()
  const raw = await file.arrayBuffer()
  const pem = new TextDecoder().decode(raw).trim().match(/^-----BEGIN CERTIFICATE-----([A-Za-z0-9+/=\s]+)-----END CERTIFICATE-----$/)
  const cert = Certificate.fromBER(pem ? Uint8Array.from(atob(pem[1]), c=>c.charCodeAt(0)) : raw)
  if (!authority(cert,0) || !supportsSigning(cert) || +cert.notBefore.value>Date.now() || +cert.notAfter.value<Date.now() || !cert.issuer.isEqual(cert.subject) || !await cert.verify()) throw Error()
  return { cert, ...await identity(cert) }
}

export type Root = Awaited<ReturnType<typeof readRoot>>

const desktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
async function systemRoots() {
  if (!desktop) return []
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const data = await invoke<string[]>('system_roots')
    return data.flatMap(value=>{
      try { return [Certificate.fromBER(Uint8Array.from(atob(value), c=>c.charCodeAt(0)))] }
      catch { return [] }
    })
  } catch { return [] }
}

// A PDF can provide intermediate certificates, never a trust anchor. Check
// embedded self-signed roots as candidates but explicitly label them untrusted.
export async function assess(signer: Certificate, embedded: Certificate[], proofs: Evidence[],
  local?: Root, system?: Certificate[], now = Date.now()): Promise<Trust> {
  const base: Trust = { chain:'unknown', from:+signer.notBefore.value, until:+signer.notAfter.value,
    issuer:label(signer.issuer), members:[] }
  try {
    if (signer.subject.isEqual(signer.issuer) && await signer.verify().catch(()=>false)) return {...base,chain:'self'}
    if (!usage(signer,0xc0) || constraints(signer)?.cA || base.from > now || base.until < now) return {...base,chain:'invalid'}
    const roots = system ?? await systemRoots()
    const pool = [...(local ? [local.cert] : []), ...roots, ...embedded.slice(0,32)]
    const queue = [[signer]]
    let budget = 64
    let fallback: Trust | undefined
    let direct: Certificate | undefined
    while (queue.length && budget > 0) {
      const path = queue.shift()!
      const tip = path.at(-1)!
      if (path.length > 10) continue
      for (const issuer of pool) {
        if (path.includes(issuer) || !tip.issuer.isEqual(issuer.subject)) continue
        if (--budget < 0) break
        if (!await tip.verify(issuer).catch(()=>false)) continue
        if (!authority(issuer,path.length-1) || !supportsSigning(issuer) ||
            +issuer.notBefore.value>now || +issuer.notAfter.value<now) {
          base.chain = 'invalid'
          continue
        }
        if (tip===signer) direct = issuer
        const full = [...path,issuer]
        const anchor = local?.cert===issuer ? 'local' : roots.includes(issuer) ? 'system' : 'untrusted'
        if (anchor==='untrusted' && !(issuer.subject.isEqual(issuer.issuer) && await issuer.verify().catch(()=>false))) {
          queue.push(full)
          continue
        }
        if (!supportsSigning(signer)) { base.chain='invalid'; continue }
        // Verify exactly the bounded path above. Each edge has already passed
        // issuer-name and signature verification, including any cross-signing.
        const engine = new CertificateChainValidationEngine({
          trustedCerts:[issuer], certs:path.slice().reverse(), checkDate:new Date(now),
          findIssuer:async cert=>[full[full.indexOf(cert)+1]],
        })
        if (!(await engine.verify()).result) { base.chain='invalid'; continue }
        const members: Member[] = []
        for (const [i, cert] of path.entries()) {
          const id = await identity(cert)
          const parent = full[i+1]
          members.push(await member(cert,parent,id.name,id.fingerprint + (await identity(parent)).fingerprint,
            proofs, desktop && anchor !== 'untrusted'))
        }
        const trust = {...base, chain:anchor, root:label(issuer.subject), members,
          recheckAt:Math.min(...full.map(c=>+c.notAfter.value))} satisfies Trust
        if (anchor !== 'untrusted') return trust
        fallback = trust
      }
    }
    if (fallback) return fallback
    // A missing root need not hide a revocation signed by the direct issuer.
    // No network access and no claim of trust for incomplete paths.
    if (direct) {
      const id = await identity(signer)
      base.members = [await member(signer,direct,id.name,id.fingerprint + (await identity(direct)).fingerprint,proofs,false)]
      base.recheckAt = +direct.notAfter.value
    }
    return base
  } catch { return base }
}
