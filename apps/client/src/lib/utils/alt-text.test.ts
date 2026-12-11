import { describe, expect, it } from 'vitest'

import { altTextOf, isMeaningfulAlt } from './alt-text'

describe('altTextOf', () => {
  it('uses the media library alternative text, trimmed', () => {
    expect(altTextOf({ alternativeText: '  The team at the Lisbon meetup ' })).toBe('The team at the Lisbon meetup')
  })

  it('is empty (decorative) without alternative text', () => {
    expect(altTextOf({ alternativeText: null })).toBe('')
    expect(altTextOf({ alternativeText: '   ' })).toBe('')
    expect(altTextOf({})).toBe('')
    expect(altTextOf(null)).toBe('')
  })

  it('never falls back to the file name', () => {
    expect(altTextOf({ alternativeText: 'IMG_2041.jpg' })).toBe('')
    expect(altTextOf({ alternativeText: 'hero-banner_final.WEBP' })).toBe('')
    expect(altTextOf({ alternativeText: 'team photo', name: 'Team Photo' })).toBe('')
  })

  it('keeps sentences that end like a file name only when they are one', () => {
    expect(altTextOf({ alternativeText: 'Our logo, as a .png file' })).toBe('Our logo, as a .png file')
    expect(altTextOf({ alternativeText: 'Version 2.0 release' })).toBe('Version 2.0 release')
  })

  it('takes an explicit override, including "" for a decorative image', () => {
    expect(altTextOf({ alternativeText: 'A chart' }, '')).toBe('')
    expect(altTextOf({ alternativeText: 'A chart' }, 'Acme')).toBe('Acme')
    expect(altTextOf({ alternativeText: 'A chart' }, null)).toBe('A chart')
  })
})

describe('isMeaningfulAlt', () => {
  it('refuses empty and file-name text', () => {
    expect(isMeaningfulAlt('')).toBe(false)
    expect(isMeaningfulAlt('photo.jpeg')).toBe(false)
    expect(isMeaningfulAlt('A photo')).toBe(true)
  })
})
