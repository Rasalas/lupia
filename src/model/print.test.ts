import { expect, it } from 'vitest'
import { marginPresets, printLayout, type PrintSettings } from './print'

const base: PrintSettings = { paper: 'A4', orientation: 'auto', perSheet: 1, margins: marginPresets.narrow.values, mode: 'fit', width: 10, marks: false }
it('vergrößert kleine Etiketten proportional und begrenzt eine feste Breite', () => {
  const size = [{ width: 20, height: 10 }]
  const sheet = printLayout(size, base)
  expect(sheet.width).toBe(297)
  expect(sheet.slots[0].image.w).toBeCloseTo(281)
  expect(sheet.slots[0].image.h).toBeCloseTo(140.5)
  expect(printLayout(size, { ...base, mode: 'width' }).slots[0].image.w).toBeCloseTo(100)
  expect(printLayout(size, { ...base, mode: 'width', width: 42 }).limited).toBe(true)
})
it('verteilt sieben Bilder auf zwei Blätter und hält Platz für Schnittmarken frei', () => {
  const sizes = Array.from({ length: 7 }, () => ({ width: 30, height: 40 }))
  const grid = printLayout(sizes, { ...base, perSheet: 4, marks: true, margins: marginPresets.none.values })
  expect(grid.slots.map((s) => s.sheet)).toEqual([0,0,0,0,1,1,1])
  for (const { box, image } of grid.slots) {
    expect(box.x).toBeGreaterThanOrEqual(5)
    expect(image.w).toBeLessThanOrEqual(box.w+1e-6)
    expect(image.h).toBeLessThanOrEqual(box.h+1e-6)
  }
})
it('zentriert den Beschnitt bei füllenden Fotos', () => {
  const { image, box } = printLayout([{ width: 1, height: 1 }], { ...base, mode: 'fill' }).slots[0]
  expect(image.x+image.w/2).toBeCloseTo(box.x+box.w/2)
  expect(image.y+image.h/2).toBeCloseTo(box.y+box.h/2)
  expect(image.w).toEqual(image.h)
  expect(image.w).toBeGreaterThanOrEqual(box.w)
})
it('belässt die physische Originalgröße auf größerem Papier', async () => {
  const { physicalSize } = await import('../pdf/density')
  const png = new Uint8Array(33)
  const view = new DataView(png.buffer)
  view.setUint32(0, 0x89504e47)
  view.setUint32(8, 9)
  view.setUint32(12, 0x70485973)
  view.setUint32(16, 10000)
  view.setUint32(20, 10000)
  png[24] = 1
  const size = physicalSize(png, 1000, 1500)!
  const { image } = printLayout([size], { ...base, mode: 'original' }).slots[0]
  expect(image.w).toBeCloseTo(100)
  expect(image.h).toBeCloseTo(150)
  png[24] = 0
  expect(physicalSize(png,1000,1500)).toBeUndefined()
})

it('spiegelt den Lochrand pro Blattseite, auch beim Mehrfachdruck', () => {
  const settings = { ...base, margins:marginPresets.punch.values, mirror:true, orientation:'portrait' as const }
  const size = {width:210,height:297}
  const back=printLayout([size], settings, 1)
  expect(back.slots[0].box).toEqual({x:10,y:10,w:175,h:277})
  const grid=printLayout([size,size,size,size], {...settings,perSheet:2})
  expect(grid.slots[0].box.x).toBe(25)
  expect(grid.slots[2].box.x).toBe(10)
  expect(grid.slots[1].box.x-grid.slots[3].box.x).toBe(15)
})

it('lässt Platz für Notizen und verwirft unmögliche Ränder', () => {
  const settings = { ...base, margins:marginPresets.notes.values, orientation:'portrait' as const }
  const size = {width:210,height:297}
  expect(printLayout([size],settings).slots[0].box).toEqual({x:10,y:10,w:150,h:277})
  expect(printLayout([size],{...settings,paper:'A7',margins:{top:0,left:40,right:40,bottom:0}})).toBeUndefined()
})
