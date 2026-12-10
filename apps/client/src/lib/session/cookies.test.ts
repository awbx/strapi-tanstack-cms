import { describe, expect, it } from 'vitest'

import { isSecureRequest } from './cookies'

describe('isSecureRequest', () => {
  it('is not Secure on plain-http local dev hosts', () => {
    for (const url of [
      'http://localhost:3000/auth/sign-in',
      'http://127.0.0.1:3000/',
      'http://[::1]:3000/',
      // pnpm dev:serve's gateway; .test is reserved (RFC 2606), never public.
      'http://dev.test/auth/sign-in',
      'http://cms.dev.test/',
      'http://app.localhost/',
    ]) {
      expect(isSecureRequest(url), url).toBe(false)
    }
  })

  it('is Secure everywhere else, plain http included (behind a TLS proxy)', () => {
    for (const url of [
      'https://dev.test/',
      'https://localhost/',
      'http://cms.example.com/',
      'http://client:3000/',
      'http://test.example.com/',
      'http://example.test.com/',
    ]) {
      expect(isSecureRequest(url), url).toBe(true)
    }
  })
})
