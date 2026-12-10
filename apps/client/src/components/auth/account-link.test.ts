import { describe, expect, it } from 'vitest'

import { isAuthPath } from './account-link'

describe('isAuthPath', () => {
  it('matches site paths into /auth', () => {
    for (const url of ['/auth', '/auth/sign-up', '/auth/sign-in?nextUrl=%2F', '/auth?x=1']) expect(isAuthPath(url), url).toBe(true)
  })
  it('leaves everything else alone', () => {
    for (const url of [null, undefined, '', '#', '/', '/authors', '/articles/auth', 'https://example.com/auth/sign-up']) {
      expect(isAuthPath(url), String(url)).toBe(false)
    }
  })
})
