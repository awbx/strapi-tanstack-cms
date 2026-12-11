import { describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-start/server-only', () => ({}))

import { getTranslator } from '@/lib/i18n/translate'
import { linkErrorReason, parseLinkError } from './links'
import { oneClickUnsubscribe } from './one-click.server'

const TOKEN = 'u.abc123.signature-signature'

describe('oneClickUnsubscribe (List-Unsubscribe URL)', () => {
  it('POST (RFC 8058) relays the one-click body to Strapi with the token', async () => {
    const fetch = vi.fn(async () => Response.json({ data: { status: 'unsubscribed' } }))
    const request = new Request(`https://site.test/api/newsletter/unsubscribe?token=${TOKEN}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    })
    const response = await oneClickUnsubscribe(request, { strapiUrl: 'http://strapi:1337/', fetch: fetch as unknown as typeof globalThis.fetch })
    expect(response.status).toBe(200)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`http://strapi:1337/api/newsletter/unsubscribe?token=${TOKEN}`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe('List-Unsubscribe=One-Click')
  })

  it('GET never unsubscribes: 303 to the confirm page', async () => {
    const fetch = vi.fn()
    const response = await oneClickUnsubscribe(new Request(`https://site.test/api/newsletter/unsubscribe?token=${TOKEN}`), {
      strapiUrl: 'http://strapi:1337',
      fetch,
    })
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe(`/newsletter/unsubscribe?token=${TOKEN}`)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('a malformed token is a 400 without calling Strapi; Strapi refusing is a 400 too', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 400 }))
    const bad = await oneClickUnsubscribe(new Request('https://site.test/api/newsletter/unsubscribe?token=<x>', { method: 'POST' }), {
      strapiUrl: 'http://s',
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    expect(bad.status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
    const refused = await oneClickUnsubscribe(new Request(`https://site.test/x?token=${TOKEN}`, { method: 'POST' }), {
      strapiUrl: 'http://s',
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    expect(refused.status).toBe(400)
  })
})

describe('link errors and copy', () => {
  it('reads Strapi reasons', () => {
    expect(linkErrorReason(400, { error: { details: { reason: 'expired' } } })).toBe('expired')
    expect(linkErrorReason(400, { error: {} })).toBe('invalid')
    expect(linkErrorReason(500, null)).toBe('error')
    expect(parseLinkError('expired')).toBe('expired')
    expect(parseLinkError('<script>')).toBe('invalid')
  })

  it('French, else the default locale (English)', () => {
    expect(getTranslator('fr', 'en')('newsletter.subscribe')).toBe("S'inscrire")
    expect(getTranslator('uk', 'en')('newsletter.subscribe')).toBe('Subscribe')
  })
})
