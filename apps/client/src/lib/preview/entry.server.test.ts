/*
 * The preview entry (/api/preview), exit and cookie. Entry URLs are signed
 * the way Strapi's preview handler signs them (@cms/shared/preview).
 */
import { previewEntryUrl, signPreviewGrant } from '@cms/shared/preview'
import { describe, expect, it } from 'vitest'

import { parseCookies } from '@/lib/session/cookies'

import { previewEntry, previewExit, readPreviewCookie } from './entry.server'
import { PREVIEW_COOKIE } from './preview'

const SECRET = 'test-preview-secret'
const NOW = Date.UTC(2026, 11, 10, 12)
const SITE = 'https://site.example'

async function entryUrl(path: string, { status = 'draft', locale = 'fr', site = SITE, now = NOW } = {}) {
  return previewEntryUrl(site, SECRET, { path, status: status as 'draft' | 'published', locale }, { now })
}

/** A URL with the given `path` but a valid signature over it (as if Strapi had signed it). */
async function signedWithRawPath(path: string) {
  const expires = Math.floor(NOW / 1000) + 60
  const signature = await signPreviewGrant(SECRET, { purpose: 'entry', path, status: 'draft', expires })
  return `${SITE}/api/preview?${new URLSearchParams({ path, status: 'draft', expires: String(expires), signature })}`
}

const enter = (url: string, options: { secret?: string; now?: number } = {}) =>
  previewEntry(new Request(url), { secret: 'secret' in options ? options.secret : SECRET, now: options.now ?? NOW })

function cookieValue(response: Response) {
  const header = response.headers.get('set-cookie') ?? ''
  return parseCookies(header.split(';')[0]).get(PREVIEW_COOKIE)
}

describe('preview entry', () => {
  it('sets the preview cookie and redirects to the page', async () => {
    const response = await enter(await entryUrl('/articles/hello?x=1'))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/articles/hello?x=1')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(await readPreviewCookie(cookieValue(response), SECRET, NOW)).toEqual({ status: 'draft', locale: 'fr' })
  })

  it('on https: httpOnly, Secure, SameSite=None and Partitioned (Strapi frames the site cross-site)', async () => {
    const header = (await enter(await entryUrl('/'))).headers.get('set-cookie')!
    expect(header).toMatch(/^cms_preview=[^;]+; Path=\/; Max-Age=3600; HttpOnly; Secure; SameSite=None; Partitioned$/)
  })

  it('on plain-http localhost: Lax and not Secure (a browser would drop SameSite=None without Secure)', async () => {
    const header = (await enter(await entryUrl('/', { site: 'http://localhost:3000' }))).headers.get('set-cookie')!
    expect(header).toMatch(/; HttpOnly; SameSite=Lax$/)
    expect(header).not.toMatch(/Secure|Partitioned/)
  })

  it('carries the published status and no locale', async () => {
    const response = await enter(await previewEntryUrl(SITE, SECRET, { path: '/', status: 'published' }, { now: NOW }))
    expect(await readPreviewCookie(cookieValue(response), SECRET, NOW)).toEqual({ status: 'published' })
  })

  it('refuses a wrong, tampered or expired signature, without a cookie', async () => {
    const url = new URL(await entryUrl('/about'))
    const tampered = new URL(url)
    tampered.searchParams.set('path', '/other')
    const asPublished = new URL(url)
    asPublished.searchParams.set('locale', 'en')
    const wrongSecret = previewEntryUrl(SITE, 'another-secret', { path: '/about', status: 'draft' }, { now: NOW })

    for (const response of [
      await enter(tampered.toString()),
      await enter(asPublished.toString()),
      await enter(await wrongSecret),
      await enter(url.toString(), { now: NOW + 2 * 60 * 60 * 1000 }),
      await enter(url.toString(), { secret: 'another-secret' }),
    ]) {
      expect(response.status).toBe(401)
      expect(response.headers.get('set-cookie')).toBeNull()
      expect(response.headers.get('location')).toBeNull()
    }
  })

  it('never redirects off the site, even with a valid signature', async () => {
    for (const path of ['//evil.example', '/\\evil.example', 'https://evil.example/', 'evil.example', '/\t/evil.example', '']) {
      const response = await enter(await signedWithRawPath(path))
      expect(response.status, path).toBe(400)
      expect(response.headers.get('location')).toBeNull()
      expect(response.headers.get('set-cookie')).toBeNull()
    }
  })

  it('refuses malformed links', async () => {
    expect((await enter(`${SITE}/api/preview`)).status).toBe(400)
    const badLocale = new URL(await entryUrl('/'))
    badLocale.searchParams.set('locale', 'fr.x')
    expect((await enter(badLocale.toString())).status).toBe(400)
    const badStatus = new URL(await entryUrl('/'))
    badStatus.searchParams.set('status', 'archived')
    expect((await enter(badStatus.toString())).status).toBe(400)
  })

  it('is off without PREVIEW_SECRET', async () => {
    const response = await enter(await entryUrl('/'), { secret: undefined })
    expect(response.status).toBe(404)
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})

describe('preview cookie', () => {
  it('cannot be forged or replayed from an entry URL', async () => {
    const value = cookieValue(await enter(await entryUrl('/')))!
    const [, locale, expires, signature] = value.split('.')
    expect(await readPreviewCookie(['published', locale, expires, signature].join('.'), SECRET, NOW)).toBeNull()
    expect(await readPreviewCookie(['draft', 'en', expires, signature].join('.'), SECRET, NOW)).toBeNull()
    expect(await readPreviewCookie(value, 'another-secret', NOW)).toBeNull()
    expect(await readPreviewCookie(value, undefined, NOW)).toBeNull()
    expect(await readPreviewCookie('draft.fr.9999999999.x', SECRET, NOW)).toBeNull()
    expect(await readPreviewCookie('1', SECRET, NOW)).toBeNull()

    // An entry URL's signature is not a cookie's.
    const entry = new URL(await entryUrl('/'))
    const replay = ['draft', 'fr', entry.searchParams.get('expires'), entry.searchParams.get('signature')].join('.')
    expect(await readPreviewCookie(replay, SECRET, NOW)).toBeNull()
  })

  it('expires', async () => {
    const value = cookieValue(await enter(await entryUrl('/')))
    expect(await readPreviewCookie(value, SECRET, NOW + 59 * 60 * 1000)).not.toBeNull()
    expect(await readPreviewCookie(value, SECRET, NOW + 61 * 60 * 1000)).toBeNull()
  })
})

describe('preview exit', () => {
  it('clears the cookie with the same attributes and goes back to the page', () => {
    const response = previewExit(new Request(`${SITE}/api/preview/exit?path=${encodeURIComponent('/events/meetup?a=1')}`))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/events/meetup?a=1')
    expect(response.headers.get('set-cookie')).toBe('cms_preview=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned')
  })

  it('goes home instead of off the site', () => {
    for (const path of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
      const response = previewExit(new Request(`${SITE}/api/preview/exit?path=${encodeURIComponent(path)}`))
      expect(response.headers.get('location'), path).toBe('/')
    }
    expect(previewExit(new Request(`${SITE}/api/preview/exit`)).headers.get('location')).toBe('/')
  })
})
