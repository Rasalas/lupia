import { describe, expect, it } from 'vitest'
import { pageRange } from './ranges'

describe('pageRange', () => {
  it('keeps the requested order and accepts both forms of dash', () => {
    expect(pageRange(' 7, 3 – 5, 1-2 ', 7)).toEqual([7, 3, 4, 5, 1, 2])
  })
  it.each(['', '2,', '-2', '0', '1.5', '7-3', '2-8', '1,1', '1-4,2', '999999999999'])('rejects invalid input %s', (value) => {
    expect(pageRange(value, 7)).toBeNull()
  })
})
