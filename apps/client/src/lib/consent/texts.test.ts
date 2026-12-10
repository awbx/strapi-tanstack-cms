import { describe, expect, it } from 'vitest'

import { consentSettingsFrom, DEFAULT_CONSENT_SETTINGS } from './texts'

describe('consentSettingsFrom', () => {
  it('falls back to the English defaults without an entry', () => {
    expect(consentSettingsFrom(null)).toEqual(DEFAULT_CONSENT_SETTINGS)
  })

  it('takes Strapi texts over the defaults, per field and per category', () => {
    const settings = consentSettingsFrom({
      enabled: false,
      policyVersion: 4,
      title: 'Les cookies',
      acceptAllLabel: 'Tout accepter',
      rejectAllLabel: '  ',
      privacyLink: { text: 'Confidentialité', url: '/privacy', newTab: null },
      categories: [
        { category: 'analytics', title: 'Mesure d’audience', description: 'Compte les visites.' },
        { category: 'unknown', title: 'Ignored' },
      ],
    })
    expect(settings.enabled).toBe(false)
    expect(settings.policyVersion).toBe(4)
    expect(settings.title).toBe('Les cookies')
    expect(settings.acceptAllLabel).toBe('Tout accepter')
    expect(settings.rejectAllLabel).toBe('Reject all')
    expect(settings.privacyLink).toEqual({ text: 'Confidentialité', url: '/privacy', newTab: false })
    expect(settings.categories.analytics).toEqual({ title: 'Mesure d’audience', description: 'Compte les visites.' })
    expect(settings.categories.marketing).toEqual(DEFAULT_CONSENT_SETTINGS.categories.marketing)
  })

  it('ignores an invalid policy version', () => {
    expect(consentSettingsFrom({ policyVersion: 0 }).policyVersion).toBe(1)
  })
})
