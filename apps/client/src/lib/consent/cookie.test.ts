import { describe, expect, it } from 'vitest'

import { CONSENT_MAX_AGE, consentCacheKey, gpcFromHeader, isCurrent, newConsentId, parseConsent, serializeConsent, type StoredConsent } from './cookie'
import { resolveConsent } from './state'

const consent: StoredConsent = {
  policyVersion: 3,
  timestamp: Date.UTC(2026, 11, 1, 10, 0, 0),
  choices: { preferences: true, analytics: false, marketing: true },
  id: 'abcDEF123_-x',
}

describe('consent cookie', () => {
  it('serializes version, time, choices and id, and parses back', () => {
    const value = serializeConsent(consent)
    expect(value).toBe(`1.3.${consent.timestamp / 1000}.pm.abcDEF123_-x`)
    expect(parseConsent(value)).toEqual(consent)
  })

  it('writes "-" when every optional category is refused', () => {
    const value = serializeConsent({ ...consent, choices: { preferences: false, analytics: false, marketing: false } })
    expect(value).toContain('.-.')
    expect(parseConsent(value)?.choices).toEqual({ preferences: false, analytics: false, marketing: false })
  })

  it('rejects anything not in the format', () => {
    for (const value of [null, '', 'yes', '2.3.1.pm.abcDEF123', '1.3.1..abcDEF123', '1.3.1.mp.abcDEF123', '1.3.1.pm.short', '1.x.1.pm.abcDEF123', '1.3.1.pm.abc DEF 123']) {
      expect(parseConsent(value), String(value)).toBeNull()
    }
  })

  it('holds only for the same policy version and within its lifetime', () => {
    const now = consent.timestamp + 1000
    expect(isCurrent(consent, 3, now)).toBe(true)
    expect(isCurrent(consent, 4, now)).toBe(false)
    expect(isCurrent(consent, 3, consent.timestamp + CONSENT_MAX_AGE * 1000 + 1)).toBe(false)
    expect(isCurrent(null, 3, now)).toBe(false)
  })

  it('makes URL-safe random ids the parser accepts', () => {
    const id = newConsentId()
    expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(newConsentId()).not.toBe(id)
    expect(parseConsent(serializeConsent({ ...consent, id }))?.id).toBe(id)
  })
})

describe('GPC and the cache key', () => {
  it('reads Sec-GPC: 1 only', () => {
    expect(gpcFromHeader('1')).toBe(true)
    expect(gpcFromHeader(' 1 ')).toBe(true)
    expect(gpcFromHeader('0')).toBe(false)
    expect(gpcFromHeader(null)).toBe(false)
  })

  it('keys on version and choices, not on the time or id', () => {
    const a = serializeConsent(consent)
    const b = serializeConsent({ ...consent, timestamp: consent.timestamp + 5000, id: 'zzzzzzzzzzzz' })
    expect(consentCacheKey(a)).toBe('3.pm')
    expect(consentCacheKey(b)).toBe(consentCacheKey(a))
    expect(consentCacheKey(serializeConsent({ ...consent, choices: { preferences: false, analytics: true, marketing: false } }))).toBe('3.a')
  })

  it('keys on GPC only when there is no answer', () => {
    expect(consentCacheKey(null, '1')).toBe('gpc')
    expect(consentCacheKey(null, null)).toBe('')
    expect(consentCacheKey(serializeConsent(consent), '1')).toBe('3.pm')
    expect(consentCacheKey('garbage', null)).toBe('')
  })
})

describe('resolveConsent', () => {
  const base = { managed: true, policyVersion: 3, now: consent.timestamp + 1000 }

  it('asks when there is no answer, with everything optional off', () => {
    expect(resolveConsent({ ...base, cookie: null, gpc: false })).toMatchObject({
      needsAnswer: true,
      choices: { preferences: false, analytics: false, marketing: false },
    })
  })

  it('uses a current answer', () => {
    const r = resolveConsent({ ...base, cookie: serializeConsent(consent), gpc: false })
    expect(r.needsAnswer).toBe(false)
    expect(r.choices).toEqual(consent.choices)
  })

  it('asks again after the policy version is raised', () => {
    const r = resolveConsent({ ...base, policyVersion: 4, cookie: serializeConsent(consent), gpc: false })
    expect(r.needsAnswer).toBe(true)
    expect(r.choices.marketing).toBe(false)
  })

  it('takes GPC as "Reject all": no banner, analytics and marketing off', () => {
    const r = resolveConsent({ ...base, cookie: null, gpc: true })
    expect(r.needsAnswer).toBe(false)
    expect(r.choices).toEqual({ preferences: false, analytics: false, marketing: false })
  })

  it('lets an explicit answer given with GPC on stand', () => {
    const r = resolveConsent({ ...base, cookie: serializeConsent(consent), gpc: true })
    expect(r.choices.marketing).toBe(true)
  })

  it('allows everything when consent is not managed', () => {
    const r = resolveConsent({ ...base, managed: false, cookie: null, gpc: true })
    expect(r.needsAnswer).toBe(false)
    expect(r.choices).toEqual({ preferences: true, analytics: true, marketing: true })
  })
})
