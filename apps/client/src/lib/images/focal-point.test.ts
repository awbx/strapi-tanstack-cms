import { describe, expect, it } from 'vitest'

import { focalObjectPosition, parseFocalPoint } from './focal-point'

describe('parseFocalPoint (Strapi upload `focalPoint`)', () => {
  it('reads { x, y } in percent', () => {
    expect(parseFocalPoint({ x: 25, y: 70 })).toEqual({ x: 25, y: 70 })
    expect(parseFocalPoint({ x: 0, y: 100 })).toEqual({ x: 0, y: 100 })
  })

  it('clamps to 0-100', () => {
    expect(parseFocalPoint({ x: -5, y: 140 })).toEqual({ x: 0, y: 100 })
  })

  it('is null when unset or not the expected shape', () => {
    expect(parseFocalPoint(null)).toBeNull()
    expect(parseFocalPoint(undefined)).toBeNull()
    expect(parseFocalPoint('50,50')).toBeNull()
    expect(parseFocalPoint({ x: 10 })).toBeNull()
    expect(parseFocalPoint({ x: '10', y: '20' })).toBeNull()
    expect(parseFocalPoint({ x: Number.NaN, y: 20 })).toBeNull()
  })
})

describe('focalObjectPosition', () => {
  it('maps the focal point to object-position', () => {
    expect(focalObjectPosition({ x: 25, y: 70 })).toBe('25% 70%')
    expect(focalObjectPosition({ x: 33.3333, y: 0 })).toBe('33.33% 0%')
  })

  it('leaves the centre (and no focal point) to the browser default', () => {
    expect(focalObjectPosition({ x: 50, y: 50 })).toBeUndefined()
    expect(focalObjectPosition(null)).toBeUndefined()
  })
})
