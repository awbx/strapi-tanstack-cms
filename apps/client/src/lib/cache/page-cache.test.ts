import { describe, expect, it, vi } from 'vitest'

import { ACCESS_COOKIE, OAUTH_NEXT_COOKIE, REFRESH_COOKIE } from '@/lib/session/cookies'
import { PREVIEW_COOKIE } from '@/lib/preview/preview'
import { BANNER_COOKIE } from '@/lib/banner-dismissal'
import { LOCALE_COOKIE } from '@/lib/i18n/locales'
import { PROFILE_SKIP_COOKIE } from '@/lib/auth/profile'
import { CONSENT_COOKIE, serializeConsent } from '@/lib/consent/cookie'

import { createPageCache, pagePolicy, VARY_COOKIES } from './page-cache'
import { TtlLru } from './lru'

const SITE = 'https://site.example'

function visit(path: string, { cookies = {}, method = 'GET', headers = {} }: { cookies?: Record<string, string>; method?: string; headers?: Record<string, string> } = {}) {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  return new Request(`${SITE}${path}`, { method, headers: { ...headers, ...(cookie ? { cookie } : {}) } })
}

const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, ...init, headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers } })

/*
 * A stand-in for the app: the page names whoever the session cookie says is
 * signed in, and counts renders.
 */
function app() {
  let renders = 0
  const next = vi.fn(async (request: Request) => {
    renders++
    const cookie = request.headers.get('cookie') ?? ''
    const user = /cms_access=([^;]+)/.exec(cookie)?.[1]
    return html(`<p>render ${renders} for ${user ?? 'visitor'} at ${new URL(request.url).pathname}</p>`)
  })
  return { next, renders: () => renders }
}

const cache = (ttlSeconds = 60, now?: () => number) => createPageCache({ ttlSeconds, maxEntries: 100, maxBytes: 1024 * 1024, now })

describe('pagePolicy', () => {
  it('keys a visitor page on origin, path and query', () => {
    expect(pagePolicy(visit('/articles?page=2'))).toEqual({ cache: true, key: `${SITE}/articles?page=2|cms_locale=;cms_banner_dismissed=` })
    const proxied = pagePolicy(visit('/fr', { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'www.example.org' } }))
    expect(proxied).toEqual({ cache: true, key: 'https://www.example.org/fr|cms_locale=;cms_banner_dismissed=' })
  })

  it('puts the language and dismissed-bar cookies in the key, ignores cookies the app does not read', () => {
    expect(VARY_COOKIES).toEqual([LOCALE_COOKIE, BANNER_COOKIE])
    const policy = pagePolicy(visit('/', { cookies: { [LOCALE_COOKIE]: 'fr', [BANNER_COOKIE]: 'abc', _ga: 'GA1.1' } }))
    expect(policy).toEqual({ cache: true, key: `${SITE}/|cms_locale=fr;cms_banner_dismissed=abc` })
    expect(pagePolicy(visit('/', { cookies: { _ga: 'x' } }))).toEqual(pagePolicy(visit('/')))
  })

  it.each([ACCESS_COOKIE, REFRESH_COOKIE, PREVIEW_COOKIE, PROFILE_SKIP_COOKIE, OAUTH_NEXT_COOKIE, 'cms_added_later'])(
    'never caches a request with %s (personal)',
    (name) => {
      expect(pagePolicy(visit('/', { cookies: { [name]: 'v' } }))).toEqual({ cache: false, private: true })
    },
  )

  it('never caches requests with credentials, sign-in or account pages', () => {
    expect(pagePolicy(visit('/', { headers: { authorization: 'Bearer x' } }))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/auth/sign-in'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/account'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/fr/newsletter/unsubscribe?token=u.x.y'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/newsletter/confirm?token=c.x.1.y'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/newsletter/confirmed')).cache).toBe(true)
    // Any locale code, not only two letters (security audit, Info).
    expect(pagePolicy(visit('/pt-BR/newsletter/unsubscribe?token=u.x.y'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/zh-Hans/newsletter/confirm?token=c.x.1.y'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/fil/newsletter/confirm/'))).toEqual({ cache: false, private: true })
  })

  it("never caches an unlisted form's secret link; caches a public form's page and embed", () => {
    expect(pagePolicy(visit('/forms/survey?token=s3cret'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/fr/forms/survey/embed?token=s3cret'))).toEqual({ cache: false, private: true })
    expect(pagePolicy(visit('/forms/survey')).cache).toBe(true)
    expect(pagePolicy(visit('/fr/forms/survey/embed')).cache).toBe(true)
  })

  it('leaves non-pages and other methods alone', () => {
    for (const path of ['/api/strapi/articles', '/api/revalidate', '/_serverFn/abc', '/metrics', '/app-config']) {
      expect(pagePolicy(visit(path))).toEqual({ cache: false, private: false })
    }
    expect(pagePolicy(visit('/', { method: 'POST' }))).toEqual({ cache: false, private: false })
  })
})

describe('page cache', () => {
  it('renders a visitor page once, then serves it from memory with a public Cache-Control', async () => {
    const pages = cache()
    const { next, renders } = app()
    const first = await pages.handle(visit('/about'), next)
    expect(first.headers.get('x-cache')).toBe('MISS')
    expect(first.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    expect(first.headers.get('vary')).toMatch(/cookie/i)
    const firstBody = await first.text()
    await vi.waitFor(() => expect(pages.stats.entries).toBe(1))

    const second = await pages.handle(visit('/about', { cookies: { _ga: 'other-visitor' } }), next)
    expect(second.headers.get('x-cache')).toBe('HIT')
    expect(second.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    expect(await second.text()).toBe(firstBody)
    expect(renders()).toBe(1)

    // HEAD reads the stored GET.
    const head = await pages.handle(visit('/about', { method: 'HEAD' }), next)
    expect(head.headers.get('x-cache')).toBe('HIT')
    expect(await head.text()).toBe('')
    expect(renders()).toBe(1)
  })

  it('never serves a signed-in page to a visitor, nor a visitor page to a signed-in user', async () => {
    const pages = cache()
    const { next, renders } = app()
    const signedIn = await pages.handle(visit('/', { cookies: { [ACCESS_COOKIE]: 'alice' } }), next)
    expect(await signedIn.text()).toContain('for alice')
    expect(signedIn.headers.get('cache-control')).toBe('private, no-store')
    expect(signedIn.headers.get('x-cache')).toBe('BYPASS')
    expect(pages.stats.entries).toBe(0)

    const visitor = await pages.handle(visit('/'), next)
    expect(await visitor.text()).toContain('for visitor')
    await vi.waitFor(() => expect(pages.stats.entries).toBe(1))

    const again = await pages.handle(visit('/', { cookies: { [ACCESS_COOKIE]: 'bob', [REFRESH_COOKIE]: 'r' } }), next)
    expect(await again.text()).toContain('for bob')
    expect(again.headers.get('cache-control')).toBe('private, no-store')
    expect(renders()).toBe(3)
  })

  it('bypasses preview mode and keeps the app\'s own Cache-Control', async () => {
    const pages = cache()
    const next = vi.fn(async () => html('<p>draft</p>', { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } }))
    const response = await pages.handle(visit('/about', { cookies: { [PREVIEW_COOKIE]: 'signed' } }), next)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    await pages.handle(visit('/about', { cookies: { [PREVIEW_COOKIE]: 'signed' } }), next)
    expect(next).toHaveBeenCalledTimes(2)
    expect(pages.stats.entries).toBe(0)
  })

  it('does not store a page that sets a cookie, has its own Cache-Control or is not a 200', async () => {
    const pages = cache()
    const responses = [
      html('<p>a</p>', { headers: { 'set-cookie': 'x=1' } }),
      html('<p>b</p>', { headers: { 'cache-control': 'private, no-store' } }),
      html('<p>c</p>', { status: 404 }),
      new Response(null, { status: 307, headers: { location: '/fr' } }),
    ]
    for (const response of responses) {
      const served = await pages.handle(visit('/x'), async () => response)
      expect(served.headers.get('x-cache')).toBeNull()
    }
    expect(pages.stats.entries).toBe(0)
    const withCookie = await pages.handle(visit('/y'), async () => html('<p>a</p>', { headers: { 'set-cookie': 'x=1' } }))
    expect(withCookie.headers.get('cache-control')).toBe('private, no-store')
  })

  it('keys pages on the dismissed-bar cookie: each value gets its own render', async () => {
    const pages = cache()
    const next = vi.fn(async (request: Request) => html(`<p>${request.headers.get('cookie') ?? 'none'}</p>`))
    const shown = await pages.handle(visit('/'), next)
    expect(await shown.text()).toBe('<p>none</p>')
    const dismissed = await pages.handle(visit('/', { cookies: { [BANNER_COOKIE]: 'h1' } }), next)
    expect(await dismissed.text()).toBe('<p>cms_banner_dismissed=h1</p>')
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('keys pages on the cookie choices: a consented visitor still gets HIT, different choices get their own render', async () => {
    const pages = cache()
    const next = vi.fn(async (request: Request) => html(`<p>${/cms_consent=[^.]+\.\d+\.\d+\.([^.]+)/.exec(request.headers.get('cookie') ?? '')?.[1] ?? 'banner'}</p>`))
    const choice = (granted: { preferences: boolean; analytics: boolean; marketing: boolean }, id: string, timestamp: number) =>
      serializeConsent({ policyVersion: 1, timestamp, choices: granted, id })
    const rejectA = choice({ preferences: false, analytics: false, marketing: false }, 'visitor-aaaa', 1_700_000_000_000)
    const rejectB = choice({ preferences: false, analytics: false, marketing: false }, 'visitor-bbbb', 1_700_000_500_000)
    const accept = choice({ preferences: true, analytics: true, marketing: true }, 'visitor-cccc', 1_700_000_000_000)

    expect(pagePolicy(visit('/', { cookies: { [CONSENT_COOKIE]: rejectA } }))).toEqual({ cache: true, key: `${SITE}/|cms_locale=;cms_banner_dismissed=;cms_consent=1.-` })

    expect(await (await pages.handle(visit('/', { cookies: { [CONSENT_COOKIE]: rejectA } }), next)).text()).toBe('<p>-</p>')
    await vi.waitFor(() => expect(pages.stats.entries).toBe(1))
    // Another visitor with the same choices (another id and time): the same page.
    const hit = await pages.handle(visit('/', { cookies: { [CONSENT_COOKIE]: rejectB } }), next)
    expect(hit.headers.get('x-cache')).toBe('HIT')
    expect(hit.headers.get('cache-control')).toMatch(/^public/)
    expect(await (await pages.handle(visit('/', { cookies: { [CONSENT_COOKIE]: accept } }), next)).text()).toBe('<p>pam</p>')
    expect(await (await pages.handle(visit('/'), next)).text()).toBe('<p>banner</p>')
    expect(next).toHaveBeenCalledTimes(3)
  })

  it('keys a visitor with no answer yet on Sec-GPC (GPC answers for them: no banner)', () => {
    const gpc = pagePolicy(visit('/', { headers: { 'sec-gpc': '1' } }))
    expect(gpc).toEqual({ cache: true, key: `${SITE}/|cms_locale=;cms_banner_dismissed=;cms_consent=gpc` })
    expect(pagePolicy(visit('/'))).not.toEqual(gpc)
  })

  it('expires pages after the TTL', async () => {
    let now = 0
    const pages = cache(60, () => now)
    const { next, renders } = app()
    await (await pages.handle(visit('/'), next)).text()
    await vi.waitFor(() => expect(pages.stats.entries).toBe(1))
    now = 59_000
    expect((await pages.handle(visit('/'), next)).headers.get('x-cache')).toBe('HIT')
    now = 60_000
    expect((await pages.handle(visit('/'), next)).headers.get('x-cache')).toBe('MISS')
    expect(renders()).toBe(2)
  })

  it('purge drops every page, and a render started before the purge is not stored', async () => {
    const pages = cache()
    const { next, renders } = app()
    await (await pages.handle(visit('/'), next)).text()
    await vi.waitFor(() => expect(pages.stats.entries).toBe(1))
    pages.purge()
    expect(pages.stats.entries).toBe(0)

    let release!: () => void
    const slow = vi.fn(async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return html('<p>old content</p>')
    })
    const pending = pages.handle(visit('/about'), slow)
    await vi.waitFor(() => expect(slow).toHaveBeenCalled())
    pages.purge() // an editor publishes while the page renders
    release()
    expect(await (await pending).text()).toBe('<p>old content</p>')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(pages.stats.entries).toBe(0)
    expect((await pages.handle(visit('/about'), next)).headers.get('x-cache')).toBe('MISS')
    expect(renders()).toBe(2)
  })

  it('renders once for concurrent misses of the same page', async () => {
    const pages = cache()
    const next = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      return html('<p>home</p>')
    })
    const responses = await Promise.all(Array.from({ length: 5 }, () => pages.handle(visit('/'), next)))
    expect(next).toHaveBeenCalledTimes(1)
    expect(responses.map((response) => response.headers.get('x-cache')).sort()).toEqual(['HIT', 'HIT', 'HIT', 'HIT', 'MISS'])
    for (const response of responses) expect(await response.text()).toBe('<p>home</p>')
  })

  it('with a TTL of 0 renders every time, still public', async () => {
    const pages = cache(0)
    const { next, renders } = app()
    const response = await pages.handle(visit('/'), next)
    expect(response.headers.get('cache-control')).toBe('public, max-age=0')
    await pages.handle(visit('/'), next)
    expect(renders()).toBe(2)
  })

  it('passes the BFF and server functions through, guarding Set-Cookie', async () => {
    const pages = cache()
    const json = Response.json({ ok: true }, { headers: { 'set-cookie': 'cms_access=x' } })
    const response = await pages.handle(visit('/_serverFn/signIn', { method: 'POST' }), async () => json)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('x-cache')).toBeNull()
  })
})

describe('TtlLru', () => {
  it('drops the least recently used past maxEntries or maxBytes', () => {
    const lru = new TtlLru<string>({ maxEntries: 2, maxBytes: 10, ttlMs: 1000 })
    lru.set('a', 'a', 4)
    lru.set('b', 'b', 4)
    lru.get('a')
    lru.set('c', 'c', 4) // over both limits: b is the least recently used
    expect(lru.get('b')).toBeUndefined()
    expect(lru.get('a')).toBe('a')
    expect(lru.bytes).toBe(8)
    expect(lru.set('big', 'big', 11)).toBe(false)
    lru.set('d', 'd', 9)
    expect(lru.size).toBe(1)
  })
})
