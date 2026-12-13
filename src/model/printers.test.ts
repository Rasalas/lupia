import { expect, it } from 'vitest'
import { choices, mediaFor, primary } from './printers'

it('respects the default without changing the order of device choices',()=>{
  const values=['Gray','*RGB','CMYK']
  expect(primary(values)).toBe('RGB')
  expect(choices(values)).toEqual(['Gray','RGB','CMYK'])
})

it('matches only supported media when the driver reports paper sizes',()=>{
  const caps={PageSize:['*A4','100x150mm','EnvDL','Custom.WIDTHxHEIGHT']}
  expect(mediaFor('A4',caps)).toBe('A4')
  expect(mediaFor('10 × 15 cm',caps)).toBe('100x150mm')
  expect(mediaFor('Umschlag DL',caps)).toBe('EnvDL')
  expect(mediaFor('A3',caps)).toBeUndefined()
  expect(mediaFor('A3',{})).toBe('A3')
})
