import { describe, expect, it, vi } from 'vitest'

import { createAuthActions } from './actions.server'
import { visitorHeaders } from './forwarded.server'

describe('visitor headers for Strapi (users-permissions rate limits per visitor)', () => {
  const from = (headers: Record<string, string>) => (name: string) => headers[name]

  it("passes the visitor's IP alone: the gateway's X-Forwarded-For entry, else the socket peer", () => {
    expect(visitorHeaders(from({ 'x-forwarded-for': '198.51.100.7, 203.0.113.9', 'user-agent': 'UA' }), '10.0.0.2')).toEqual({
      'user-agent': 'UA',
      'x-forwarded-for': '203.0.113.9',
    })
    expect(visitorHeaders(from({}), '203.0.113.10')).toEqual({ 'x-forwarded-for': '203.0.113.10' })
    // Junk is not an address: nothing rather than a forged value.
    expect(visitorHeaders(from({ 'x-forwarded-for': 'evil\r\nx: y' }), undefined)).toEqual({})
  })

  it('every sign-in call to Strapi carries it, so visitors do not share one rate-limit bucket', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({ error: { status: 400 } }, { status: 400 }))
    const actions = createAuthActions({
      strapiUrl: 'http://strapi.internal:1337',
      fetch: fetchMock as typeof fetch,
      fetchAsUser: vi.fn(),
      hasSession: () => false,
      establishSession: vi.fn(),
      clearSession: vi.fn(),
      forwardedHeaders: () => visitorHeaders(from({ 'x-forwarded-for': '203.0.113.9' }), undefined),
      oauthSessionCookie: () => undefined,
      clearOAuthSession: vi.fn(),
      takeOAuthCallbackURL: () => undefined,
    })
    await actions.signInEmail({ email: 'ada@example.com', password: 'secret' })
    await actions.magicLinkVerify({ token: 't'.repeat(32) })
    await actions.phoneVerify({ phoneNumber: '+212612345678', code: '123456' })
    expect(fetchMock.mock.calls.map(([, init]) => new Headers(init!.headers).get('x-forwarded-for'))).toEqual(['203.0.113.9', '203.0.113.9', '203.0.113.9'])
  })
})
