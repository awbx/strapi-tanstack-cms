import { describe, expect, it } from 'vitest'

import { frameAncestorsPolicy, withFrameAncestors } from './frame-ancestors'

describe('frameAncestorsPolicy', () => {
  it("allows Strapi's public origin (the admin), runtime URL first", () => {
    expect(frameAncestorsPolicy({ STRAPI_PUBLIC_URL: 'https://cms-strapi.example/', VITE_STRAPI_URL: 'http://localhost:1337' })).toBe(
      'frame-ancestors https://cms-strapi.example',
    )
    expect(frameAncestorsPolicy({ VITE_STRAPI_URL: 'http://localhost/strapi' })).toBe('frame-ancestors http://localhost')
  })

  it('falls back to the site itself', () => {
    expect(frameAncestorsPolicy({})).toBe("frame-ancestors 'self'")
    expect(frameAncestorsPolicy({ VITE_STRAPI_URL: '/strapi' })).toBe("frame-ancestors 'self'")
  })
})

describe('withFrameAncestors', () => {
  const policy = 'frame-ancestors https://admin.example'
  const html = () => new Response('<html></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } })

  it('sets it on HTML documents only', () => {
    expect(withFrameAncestors(html(), policy).headers.get('content-security-policy')).toBe(policy)
    const json = withFrameAncestors(Response.json({}), policy)
    expect(json.headers.get('content-security-policy')).toBeNull()
  })

  it('adds to an existing policy, keeps one that has its own', () => {
    const existing = html()
    existing.headers.set('content-security-policy', "default-src 'self'")
    expect(withFrameAncestors(existing, policy).headers.get('content-security-policy')).toBe(`default-src 'self'; ${policy}`)
    const own = html()
    own.headers.set('content-security-policy', "frame-ancestors 'none'")
    expect(withFrameAncestors(own, policy).headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
  })

  it('copies responses with immutable headers', async () => {
    const immutable = html()
    Object.defineProperty(immutable.headers, 'set', {
      value: () => {
        throw new TypeError('immutable')
      },
    })
    const result = withFrameAncestors(immutable, policy)
    expect(result.headers.get('content-security-policy')).toBe(policy)
    expect(await result.text()).toBe('<html></html>')
  })
})
