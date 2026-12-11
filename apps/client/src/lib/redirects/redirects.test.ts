import { indexRedirects, normalizePath } from '@cms/shared/redirects'
import { describe, expect, it } from 'vitest'

import { GONE_HEADER, goneResponse, mayRedirect, redirectOutcome, redirectResponse, withGoneHeader } from './redirects'

const table = indexRedirects([
  { from: '/blog', to: '/articles', type: 301 },
  { from: '/fr/blog', to: '/fr/articles?tri=recent', type: 302 },
  { from: '/old-event', to: null, type: 410 },
  { from: '/partner', to: 'https://partner.example.com/landing', type: 301 },
  { from: '/café', to: '/menu/été', type: 301 },
])

const get = (path: string, init?: RequestInit) => new Request(`http://site.test${path}`, init)

describe('normalization', () => {
  it('matches one path however it is written', () => {
    expect(normalizePath('/blog/')).toBe('/blog')
    expect(normalizePath('//blog')).toBe('/blog')
    expect(normalizePath('/caf%C3%A9')).toBe('/café')
  })
})

describe('redirectOutcome', () => {
  it('redirects with the status and target, the query string kept', () => {
    expect(redirectOutcome(table, get('/blog'))).toEqual({ kind: 'redirect', status: 301, location: '/articles' })
    expect(redirectOutcome(table, get('/blog/?utm_source=x'))).toEqual({ kind: 'redirect', status: 301, location: '/articles?utm_source=x' })
    expect(redirectOutcome(table, get('/fr/blog?page=2'))).toEqual({ kind: 'redirect', status: 302, location: '/fr/articles?tri=recent&page=2' })
    expect(redirectOutcome(table, get('/partner'))).toEqual({ kind: 'redirect', status: 301, location: 'https://partner.example.com/landing' })
  })

  it('matches percent-encoded paths and sends an ASCII Location', () => {
    expect(redirectOutcome(table, get('/caf%C3%A9'))).toEqual({ kind: 'redirect', status: 301, location: '/menu/%C3%A9t%C3%A9' })
  })

  it('answers gone for a 410', () => {
    expect(redirectOutcome(table, get('/old-event'))).toEqual({ kind: 'gone' })
  })

  it('leaves other paths, other methods and reserved paths alone', () => {
    expect(redirectOutcome(table, get('/articles'))).toBeNull()
    expect(redirectOutcome(table, get('/blog/post'))).toBeNull()
    expect(redirectOutcome(table, get('/blog', { method: 'POST' }))).toBeNull()
    expect(redirectOutcome(table, get('/blog', { method: 'HEAD' }))).not.toBeNull()
    for (const path of ['/api/revalidate', '/_serverFn/abc', '/assets/main.js', '/admin', '/uploads/a.png']) {
      expect(mayRedirect(get(path))).toBe(false)
    }
  })
})

describe('responses', () => {
  it('builds the redirect', () => {
    const response = redirectResponse(301, '/articles')
    expect(response.status).toBe(301)
    expect(response.headers.get('location')).toBe('/articles')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
    expect(redirectResponse(302, '/x').headers.get('cache-control')).toBe('no-cache')
  })

  it('turns the rendered page into a 410 that is not indexed', async () => {
    const page = new Response('<html>gone</html>', { status: 404, headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=60' } })
    const response = goneResponse(page)
    expect(response.status).toBe(410)
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(response.headers.get('content-type')).toBe('text/html')
    expect(await response.text()).toBe('<html>gone</html>')
  })

  it('keeps a signed-in visitor\'s 410 out of shared caches (security audit L4)', () => {
    const page = () => new Response('<html>gone</html>', { status: 404, headers: { 'content-type': 'text/html' } })
    const signedIn = get('/old-event', { headers: { cookie: 'theme=dark; cms_session=abc' } })
    expect(goneResponse(page(), signedIn).headers.get('cache-control')).toBe('private, no-store')
    const refreshed = new Response('<html>gone</html>', { status: 404, headers: { 'content-type': 'text/html', 'set-cookie': 'cms_session=new; HttpOnly' } })
    expect(goneResponse(refreshed, get('/old-event')).headers.get('cache-control')).toBe('private, no-store')
    // Other cookies (analytics) do not make it personal.
    expect(goneResponse(page(), get('/old-event', { headers: { cookie: '_ga=1' } })).headers.get('cache-control')).toBe('no-cache')
  })

  it("sets the gone marker, and never keeps the visitor's own", () => {
    expect(withGoneHeader(get('/old-event'), true).headers.get(GONE_HEADER)).toBe('1')
    const plain = get('/about')
    expect(withGoneHeader(plain, false)).toBe(plain)
    expect(withGoneHeader(get('/about', { headers: { [GONE_HEADER]: '1' } }), false).headers.has(GONE_HEADER)).toBe(false)
  })
})
