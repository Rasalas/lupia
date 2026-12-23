import { expect, it } from 'vitest'
import { recentPasswords, rememberPassword } from './passwords'

it('offers the last three different passwords, newest first', () => {
  const passwords = new Map<string, string>()
  expect(recentPasswords(undefined)).toEqual([])
  for (const [key, value] of ['a1', 'b2', 'c3', 'd3', 'e4']) rememberPassword(passwords, key, value)
  expect(recentPasswords(passwords)).toEqual(['4', '3', '2'])
  rememberPassword(passwords, 'a', '1')
  expect(recentPasswords(passwords)).toEqual(['1', '4', '3'])
})
