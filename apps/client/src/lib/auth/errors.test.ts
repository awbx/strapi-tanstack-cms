import { strapiAuthError } from '@cms/strapi-client/auth'
import { AUTH_ERROR_CODES } from '@cms/strapi-schemas/auth'
import { describe, expect, it } from 'vitest'

import { AUTH_ERROR_MESSAGES, authErrorMessage } from './errors'
import { enabledSignInMethods } from './features'
import { socialSignInURL } from './client'

describe('authErrorMessage', () => {
  it('has a message for every auth-extras code', () => {
    for (const code of Object.values(AUTH_ERROR_CODES)) expect(AUTH_ERROR_MESSAGES[code]).toBeTruthy()
  })

  it('tells an existing account to sign in and link', () => {
    const error = strapiAuthError(400, 'ApplicationError', 'An account already exists', { code: 'ACCOUNT_EXISTS' })
    expect(authErrorMessage(error)).toMatch(/sign in with your existing method/i)
  })

  it('words users-permissions errors without a code', () => {
    expect(authErrorMessage(strapiAuthError(400, 'ValidationError', 'Invalid identifier or password'))).toBe('Wrong email or password.')
    expect(authErrorMessage(strapiAuthError(429, 'RateLimitError', 'Too many requests, please try again later.'))).toMatch(/too many/i)
    expect(authErrorMessage(strapiAuthError(500, 'InternalServerError', 'stack trace here'))).toBe('Something went wrong. Try again.')
  })
})

describe('feature gating', () => {
  it('shows only the enabled sign-in methods, in order', () => {
    expect(enabledSignInMethods({ password: true, 'magic-link': false, phone: true })).toEqual(['password', 'phone'])
    expect(enabledSignInMethods({ password: false, 'magic-link': false, phone: false })).toEqual([])
  })
})

describe('socialSignInURL', () => {
  it('starts on this site, with the next page as a parameter', () => {
    expect(socialSignInURL({ provider: 'google' })).toBe('/auth/social/google')
    expect(socialSignInURL({ provider: 'google', callbackURL: '/a?b=c' })).toBe('/auth/social/google?nextUrl=%2Fa%3Fb%3Dc')
  })
})
