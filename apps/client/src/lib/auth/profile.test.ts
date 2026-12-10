import { describe, expect, it } from 'vitest'

import {
  COMPLETE_PROFILE_PATH,
  completeProfileSearchSchema,
  firstIncompleteStep,
  languageFromAcceptLanguage,
  nextProfileStep,
  previousProfileStep,
  profileProgress,
  profileRedirect,
  resolveProfileStep,
} from './profile'

const incomplete = { id: 7, profileCompletedAt: null }
const complete = { id: 7, profileCompletedAt: '2026-12-01T00:00:00.000Z' }

describe('profileRedirect', () => {
  it('sends an incomplete profile to complete it, keeping where the user was going', () => {
    expect(profileRedirect(incomplete, '/account?tab=devices', undefined, true)).toEqual({
      to: COMPLETE_PROFILE_PATH,
      search: { nextUrl: '/account?tab=devices' },
    })
  })

  it('lets complete profiles, signed-out visitors and disabled auth through', () => {
    expect(profileRedirect(complete, '/account', undefined, true)).toBeNull()
    expect(profileRedirect(null, '/account', undefined, true)).toBeNull()
    expect(profileRedirect(incomplete, '/account', undefined, false)).toBeNull()
  })

  it('never redirects the complete-profile page to itself', () => {
    expect(profileRedirect(incomplete, `${COMPLETE_PROFILE_PATH}?nextUrl=%2Farticles`, undefined, true)).toBeNull()
    expect(profileRedirect(incomplete, `${COMPLETE_PROFILE_PATH}/`, undefined, true)).toBeNull()
  })

  it('"Skip for now" holds for the user who pressed it only', () => {
    expect(profileRedirect(incomplete, '/account', '7', true)).toBeNull()
    expect(profileRedirect(incomplete, '/account', '8', true)).not.toBeNull()
  })

  it('drops a nextUrl that would leave the site', () => {
    expect(profileRedirect(incomplete, '//evil.example/x', undefined, true)).toEqual({ to: COMPLETE_PROFILE_PATH, search: {} })
  })
})

describe('profileProgress', () => {
  it('counts the parts that have answers', () => {
    expect(profileProgress({}).done).toBe(0)
    const progress = profileProgress({ firstName: 'Ada', lastName: 'Lovelace', company: 'Acme' })
    expect(progress).toMatchObject({ done: 2, total: 3, percent: 67 })
  })
})

describe('the step to show', () => {
  const blank = { id: 7, username: 'user1234', firstName: null, lastName: null, language: null }
  const about = { ...blank, firstName: 'Ada', lastName: 'Lovelace' }

  it('starts at the first step the saved profile has not answered', () => {
    expect(firstIncompleteStep(blank)).toBe('about')
    expect(firstIncompleteStep(about)).toBe('work')
    expect(firstIncompleteStep({ ...about, company: 'Acme' })).toBe('preferences')
    // Work is optional: past it once the preferences are saved.
    expect(firstIncompleteStep({ ...about, language: 'fr' as const })).toBe('review')
  })

  it('opens the step asked for when reachable, the first incomplete one otherwise', () => {
    expect(resolveProfileStep(blank, undefined)).toBe('about')
    expect(resolveProfileStep(blank, 'preferences')).toBe('about')
    expect(resolveProfileStep(about, 'preferences')).toBe('preferences')
    expect(resolveProfileStep(about, 'review')).toBe('work')
    expect(resolveProfileStep({ ...about, language: 'en' as const }, 'about')).toBe('about')
    expect(resolveProfileStep({ ...about, language: 'en' as const }, 'review')).toBe('review')
  })

  it('reads ?step= and drops anything else', () => {
    expect(completeProfileSearchSchema.parse({ step: 'work', nextUrl: '/articles' })).toEqual({ step: 'work', nextUrl: '/articles' })
    expect(completeProfileSearchSchema.parse({ step: 'admin', nextUrl: '//evil.example' })).toEqual({})
  })

  it('walks the steps in order', () => {
    expect(nextProfileStep('about')).toBe('work')
    expect(nextProfileStep('review')).toBe('review')
    expect(previousProfileStep('work')).toBe('about')
    expect(previousProfileStep('about')).toBe('about')
  })
})

describe('languageFromAcceptLanguage', () => {
  it('picks the best site locale, English otherwise', () => {
    expect(languageFromAcceptLanguage('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr')
    expect(languageFromAcceptLanguage('de-DE,uk;q=0.5,en;q=0.7')).toBe('en')
    expect(languageFromAcceptLanguage('de;q=1, uk;q=0.4')).toBe('uk')
    expect(languageFromAcceptLanguage(undefined)).toBe('en')
    expect(languageFromAcceptLanguage('fr;q=0')).toBe('en')
  })
})
