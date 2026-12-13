import type { Trust } from '../pdf/trust'

export type Certificate = { fingerprint: string; name: string }
export type Decision = Certificate & { choice: 'confirmed' | 'rejected' }
export type Inspection = { status: 'invalid' | 'unsupported' } |
  { status: 'intact' | 'earlier'; certificate: Certificate; trust: Trust }

export const decisionsKey = 'lupia-certificate-decisions-v1'

export function readDecisions(): Decision[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(decisionsKey) ?? '[]')
    return Array.isArray(data) ? data.filter(item => item && typeof item.name === 'string' &&
      typeof item.fingerprint === 'string' && /^[A-F0-9]{64}$/.test(item.fingerprint) &&
      (item.choice === 'confirmed' || item.choice === 'rejected')) : []
  } catch { return [] }
}

function normalize(name: string) {
  return name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
}

// Only an exact fingerprint match can carry a decision. A name match
// with another certificate is a reason to ask, never proof of identity.
export function compareCertificate(cert: Certificate, decisions: Decision[]) {
  const match = decisions.find(item => item.fingerprint === cert.fingerprint)
  if (match) return match.choice
  const name = normalize(cert.name)
  return name && decisions.some(item => item.choice === 'confirmed' && normalize(item.name) === name)
    ? 'changed' : 'unknown'
}
