import { expect, it } from 'vitest'
import { armAngle, coastDistance } from './RecordGroove'

it('bremst ab der Wiedergabegeschwindigkeit stetig bis zum Stillstand', () => {
  const step = .01
  const travel = Array.from({length:101},(_,i)=>coastDistance(i*step))
  expect(travel[0]).toBe(0)
  expect(travel.at(-1)).toBe(1)
  const speed = travel.slice(1).map((v,i)=>(v-travel[i])/(2*step))
  expect(speed[0]).toBeCloseTo(1,3)
  expect(speed.at(-1)).toBeCloseTo(0,3)
  expect(speed.every((v,i)=>v>0 && (!i || v<speed[i-1]))).toBe(true)
})

it('führt die Nadel beim Auslaufen vom Rand auf das Bild', () => {
  const radius = (progress:number,runout=0) => {
    const angle = armAngle(progress,runout)*Math.PI/180
    return Math.hypot(340-192*Math.sin(angle)-170,30+192*Math.cos(angle)-170)
  }
  expect(radius(0)).toBeCloseTo(155)
  const labelRadius = 340*.19
  expect(radius(1)).toBeGreaterThanOrEqual(labelRadius)
  expect(radius(1)).toBeLessThan(labelRadius+1)
  expect(radius(1,1)).toBeLessThan(labelRadius-12)
  expect(radius(1,1)).toBeGreaterThan(labelRadius/2)
})
