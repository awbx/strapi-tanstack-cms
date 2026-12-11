import { describe, expect, it } from 'vitest'

import {
  contentSecurityPolicy,
  createNonce,
  cspMode,
  MAP_TILES_ORIGIN,
  TURNSTILE_ORIGIN,
  withContentSecurityPolicy,
  withSecurityHeaders,
  YOUTUBE_ORIGIN,
} from './headers'

const directive = (policy: string, name: string) =>
  policy
    .split('; ')
    .find((part) => part.startsWith(`${name} `))
    ?.split(' ')
    .slice(1) ?? []

describe('withSecurityHeaders', () => {
  it('adds nosniff, the referrer policy and the permissions policy to any response', () => {
    const response = withSecurityHeaders(new Response('{}', { headers: { 'content-type': 'application/json' } }))
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    const permissions = response.headers.get('permissions-policy')!
    expect(permissions).toContain('camera=()')
    expect(permissions).toContain('microphone=()')
    // A form's map field asks for the visitor's location.
    expect(permissions).toContain('geolocation=(self)')
  })

  it("keeps a route's own value, and copies immutable responses", () => {
    const own = withSecurityHeaders(new Response('', { headers: { 'referrer-policy': 'no-referrer' } }))
    expect(own.headers.get('referrer-policy')).toBe('no-referrer')
    const passedThrough = Response.redirect('https://example.com/', 302)
    expect(withSecurityHeaders(passedThrough).headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('contentSecurityPolicy', () => {
  it("allows the site's scripts and the request's nonce only, plus Turnstile", () => {
    const policy = contentSecurityPolicy('abc123', {})
    expect(directive(policy, 'script-src')).toEqual(["'self'", "'nonce-abc123'", TURNSTILE_ORIGIN])
    expect(directive(policy, 'script-src')).not.toContain("'unsafe-inline'")
    expect(directive(policy, 'object-src')).toEqual(["'none'"])
    expect(directive(policy, 'base-uri')).toEqual(["'self'"])
    expect(directive(policy, 'frame-src')).toEqual([TURNSTILE_ORIGIN, YOUTUBE_ORIGIN])
    expect(directive(policy, 'img-src')).toContain(MAP_TILES_ORIGIN)
    // frame-ancestors is lib/preview/frame-ancestors.ts's.
    expect(policy).not.toContain('frame-ancestors')
  })

  it("allows the uploads' origins (Strapi, IMAGE_SOURCES) for images and media", () => {
    const policy = contentSecurityPolicy('n', {
      STRAPI_PUBLIC_URL: 'https://cms-strapi.example.com/',
      VITE_STRAPI_URL: '/strapi',
      IMAGE_SOURCES: 'https://cdn.example.net/media/, not a url',
    })
    expect(directive(policy, 'img-src')).toEqual(expect.arrayContaining(['https://cms-strapi.example.com', 'https://cdn.example.net']))
    expect(directive(policy, 'media-src')).toEqual(expect.arrayContaining(['https://cms-strapi.example.com', 'https://cdn.example.net']))
  })

  it("allows the analytics provider's origins, from the environment", () => {
    const plausible = contentSecurityPolicy('n', { ANALYTICS_PROVIDER: 'plausible' })
    expect(directive(plausible, 'script-src')).toContain('https://plausible.io')
    expect(directive(plausible, 'connect-src')).toContain('https://plausible.io')

    const umami = contentSecurityPolicy('n', { ANALYTICS_PROVIDER: 'umami', ANALYTICS_SCRIPT_URL: 'https://umami.site.test/script.js' })
    expect(directive(umami, 'script-src')).toContain('https://umami.site.test')
    expect(directive(umami, 'connect-src')).toContain('https://umami.site.test')

    const ga4 = contentSecurityPolicy('n', { ANALYTICS_PROVIDER: 'ga4', ANALYTICS_SITE_ID: 'G-X' })
    expect(directive(ga4, 'script-src')).toContain('https://*.googletagmanager.com')
    expect(directive(ga4, 'connect-src')).toContain('https://*.google-analytics.com')

    expect(directive(contentSecurityPolicy('n', {}), 'connect-src')).toEqual(["'self'"])
  })

  it("allows the browser's error reports to the DSN's host", () => {
    const policy = contentSecurityPolicy('n', { PUBLIC_SENTRY_DSN: 'https://key@glitchtip.example.com/3' })
    expect(directive(policy, 'connect-src')).toEqual(["'self'", 'https://glitchtip.example.com'])
  })
})

describe('withContentSecurityPolicy', () => {
  const html = () => new Response('<html></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } })

  it('enforces the policy on HTML pages by default', () => {
    expect(cspMode({})).toBe('enforce')
    const response = withContentSecurityPolicy(html(), "script-src 'self'", 'enforce')
    expect(response.headers.get('content-security-policy')).toBe("script-src 'self'")
  })

  it('reports only, or sends none, when CONTENT_SECURITY_POLICY says so', () => {
    expect(cspMode({ CONTENT_SECURITY_POLICY: 'report-only' })).toBe('report-only')
    const reported = withContentSecurityPolicy(html(), "script-src 'self'", 'report-only')
    expect(reported.headers.get('content-security-policy')).toBeNull()
    expect(reported.headers.get('content-security-policy-report-only')).toBe("script-src 'self'")
    expect(cspMode({ CONTENT_SECURITY_POLICY: 'off' })).toBe('off')
    expect(withContentSecurityPolicy(html(), 'x', 'off').headers.has('content-security-policy')).toBe(false)
  })

  it('leaves other responses and pages with their own policy alone', () => {
    const json = withContentSecurityPolicy(new Response('{}', { headers: { 'content-type': 'application/json' } }), 'x', 'enforce')
    expect(json.headers.has('content-security-policy')).toBe(false)
    const own = new Response('', { headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'none'" } })
    expect(withContentSecurityPolicy(own, 'x', 'enforce').headers.get('content-security-policy')).toBe("default-src 'none'")
  })
})

describe('createNonce', () => {
  it('is 128 random bits, different every time', () => {
    const a = createNonce()
    expect(Buffer.from(a, 'base64')).toHaveLength(16)
    expect(createNonce()).not.toBe(a)
  })
})
