import { describe, expect, it } from 'vitest'

import { COMPLETE_PROFILE_PATH, profileProgress, profileRedirect } from './profile'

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
