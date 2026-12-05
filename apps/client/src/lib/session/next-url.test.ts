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

  it('the sign-in page reads the email confirmation flag', () => {
    expect(signInPageSearchSchema.parse({ confirmed: 1 }).confirmed).toBe('1')
    expect(signInPageSearchSchema.parse({}).confirmed).toBeUndefined()
  })
})
