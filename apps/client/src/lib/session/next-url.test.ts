import { describe, expect, it } from 'vitest'

import { signInPageSearchSchema, signInSearchSchema } from './next-url'

describe('nextUrl', () => {
  it('keeps a path on this site', () => {
    expect(signInSearchSchema.parse({ nextUrl: '/account?tab=2#x' })).toEqual({ nextUrl: '/account?tab=2#x' })
  })

  it('drops anything that leaves the site', () => {
    for (const nextUrl of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 42]) {
      expect(signInSearchSchema.parse({ nextUrl }).nextUrl).toBeUndefined()
    }
  })

  it('drops control characters and backslashes (browsers strip tabs and newlines: /\t/evil.example is //evil.example)', () => {
    for (const nextUrl of ['/\t/evil.example', '/\n/evil.example', '/\r\n/evil.example', '/a\\b', '/ok\u0000', '/x\u007f', '/\u2028x']) {
      expect(signInSearchSchema.parse({ nextUrl }).nextUrl, JSON.stringify(nextUrl)).toBeUndefined()
    }
    expect(signInSearchSchema.parse({ nextUrl: '/search?q=a%20b' }).nextUrl).toBe('/search?q=a%20b')
  })

  it('the sign-in page reads the email confirmation flag', () => {
    expect(signInPageSearchSchema.parse({ confirmed: 1 }).confirmed).toBe('1')
    expect(signInPageSearchSchema.parse({}).confirmed).toBeUndefined()
  })
})
