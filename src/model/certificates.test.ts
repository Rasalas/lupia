import { describe, expect, it } from 'vitest'
import { compareCertificate, type Decision } from './certificates'

const first = {name:'Max Mustermann', fingerprint:'A'.repeat(64)}
const second = {...first, fingerprint:'B'.repeat(64)}
const confirmed: Decision = {...first, choice:'confirmed'}

describe('local certificate decisions', () => {
  it('does not trust first contact or another certificate with the same name', () => {
    expect(compareCertificate(first,[])).toBe('unknown')
    expect(compareCertificate(first,[confirmed])).toBe('confirmed')
    expect(compareCertificate({...second,name:' MAX  mustermann '},[confirmed])).toBe('changed')
    expect(compareCertificate({...second,name:''},[confirmed])).toBe('unknown')
  })
  it('can reject a mistaken first contact and confirm the second independently', () => {
    const choices:Decision[] = [{...first,choice:'rejected'},{...second,choice:'confirmed'}]
    expect(compareCertificate(first,choices)).toBe('rejected')
    expect(compareCertificate(second,choices)).toBe('confirmed')
    expect(compareCertificate(first,choices.slice(1))).toBe('changed')
  })
})
