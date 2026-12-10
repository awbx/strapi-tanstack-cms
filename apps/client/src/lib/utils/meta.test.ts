import { describe, expect, it } from 'vitest'

import { siteNameOf, withSiteName } from './meta'

describe('withSiteName', () => {
  it('adds the site name after the page title', () => {
    expect(withSiteName('Sign in', 'Acme')).toBe('Sign in | Acme')
  })

  it('is the site name alone without a page title', () => {
    expect(withSiteName(undefined, 'Acme')).toBe('Acme')
    expect(withSiteName('  ', 'Acme')).toBe('Acme')
  })

  it('never repeats the site name', () => {
    expect(withSiteName('Acme', 'Acme')).toBe('Acme')
    expect(withSiteName('Pricing | Acme', 'Acme')).toBe('Pricing | Acme')
    expect(withSiteName("À propos d'Acme", 'Acme')).toBe("À propos d'Acme")
  })

  it('appends when the name is only part of a word', () => {
    expect(withSiteName('Acmeology', 'Acme')).toBe('Acmeology | Acme')
  })
})

describe('siteNameOf', () => {
  it('reads the name from the title suffix, separator or not', () => {
    expect(siteNameOf('Acme')).toBe('Acme')
    expect(siteNameOf('| Acme')).toBe('Acme')
    expect(siteNameOf(' — Acme ')).toBe('Acme')
  })

  it('falls back when the suffix is empty', () => {
    expect(siteNameOf(null)).toBe('Acme')
    expect(siteNameOf('', 'Site')).toBe('Site')
  })
})
