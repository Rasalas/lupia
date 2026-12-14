import { expect, it } from 'vitest'
import { readSwatches } from './swatches'

it('prefers the named version of an Adobe Photoshop palette', async () => {
  const bytes = Buffer.from('000100010000ffff000000000000000200010000ffff000000000000000000040052006500640000','hex')
  expect(await readSwatches(new File([bytes],'colors.aco'))).toEqual([{name:'Red', model:'RGB', hex:'#FF0000'}])
})

it('reads big-endian ASE colors and rejects truncated blocks', async () => {
  const bytes = Buffer.from('41534546000100000000000100010000001600010000524742203f8000003f000000000000000002','hex')
  expect(await readSwatches(new File([bytes],'orange.ASE'))).toEqual([{name:'',model:'RGB',hex:'#FF8000'}])
  await expect(readSwatches(new File([bytes.slice(0,-1)],'short.ase'))).rejects.toThrow()
})
