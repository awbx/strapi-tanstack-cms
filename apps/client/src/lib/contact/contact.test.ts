import { describe, expect, it, vi } from 'vitest'

import { contactResult, GENERIC_CONTACT_ERROR, tooManyMessages } from './result'
import { sendContactMessage, visitorIp } from './send.server'

const STRAPI = 'http://strapi.internal:1337'

const strapiError = (status: number, name: string, message: string, details: Record<string, unknown> = {}, headers: HeadersInit = {}) =>
  Response.json({ data: null, error: { status, name, message, details } }, { status, headers })

describe('contactResult', () => {
  it('maps a 2xx to ok', () => {
    expect(contactResult(200, { data: { ok: true } })).toEqual({ ok: true })
  })

  it('maps a 400 to field errors', () => {
    const result = contactResult(400, {
      error: {
        name: 'ValidationError',
        message: 'Please check the form',
        details: {
          errors: [
            { path: ['email'], message: 'Enter a valid email address', name: 'ValidationError' },
            { path: [], message: 'Unrecognized key: "x"', name: 'ValidationError' },
            { message: 'no path' },
          ],
        },
      },
    })
    expect(result).toEqual({
      ok: false,
      kind: 'validation',
      message: 'Please check the form.',
      fieldErrors: [
        { path: ['email'], message: 'Enter a valid email address' },
        { path: [], message: 'Unrecognized key: "x"' },
      ],
    })
  })

  it('maps a 413 to an error on the message', () => {
    const result = contactResult(413, { error: { message: 'too large' } })
    expect(result).toMatchObject({ ok: false, kind: 'validation', fieldErrors: [{ path: ['message'] }] })
  })

  it('maps a 429 to "try again in N minutes" from Retry-After, else the body', () => {
    expect(contactResult(429, null, '540')).toEqual({
      ok: false,
      kind: 'rate-limited',
      retryAfter: 540,
      message: 'Too many messages, try again in 9 minutes.',
    })
    expect(contactResult(429, { error: { details: { retryAfter: 30 } } }, null)).toMatchObject({
      retryAfter: 30,
      message: 'Too many messages, try again in 1 minute.',
    })
    expect(contactResult(429, null, null)).toMatchObject({ retryAfter: 60 })
  })

  it('maps anything else to a generic message, never Strapi words', () => {
    for (const status of [401, 403, 404, 500, 502, 503]) {
      expect(contactResult(status, { error: { message: 'Internal Server Error: stack...' } })).toEqual({
        ok: false,
        kind: 'error',
        message: GENERIC_CONTACT_ERROR,
      })
    }
  })

  it('words the wait in minutes, then hours', () => {
    expect(tooManyMessages(1)).toBe('Too many messages, try again in 1 minute.')
    expect(tooManyMessages(600)).toBe('Too many messages, try again in 10 minutes.')
    expect(tooManyMessages(3600)).toBe('Too many messages, try again in 60 minutes.')
    expect(tooManyMessages(3700)).toBe('Too many messages, try again in 2 hours.')
  })
})

describe('visitorIp', () => {
  it('takes the entry the nearest proxy wrote, not the ones the browser can forge', () => {
    expect(visitorIp('203.0.113.7', '10.0.0.5')).toBe('203.0.113.7')
    expect(visitorIp('6.6.6.6, 203.0.113.7', '10.0.0.5')).toBe('203.0.113.7')
    expect(visitorIp('2001:db8::1', undefined)).toBe('2001:db8::1')
  })

  it('falls back to the socket peer without a proxy', () => {
    expect(visitorIp(undefined, '127.0.0.1')).toBe('127.0.0.1')
    expect(visitorIp('', '::1')).toBe('::1')
  })

  it('drops anything that is not an address', () => {
    expect(visitorIp('evil\r\nx-injected: 1', undefined)).toBeUndefined()
    expect(visitorIp('unknown', undefined)).toBeUndefined()
    expect(visitorIp(undefined, undefined)).toBeUndefined()
  })
})

describe('sendContactMessage', () => {
  const body = { name: 'Ada', email: 'ada@example.com', message: 'Hello there!', consent: true }

  function setup(response: () => Response | Promise<Response>) {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response())
    return { fetchMock, deps: { strapiUrl: `${STRAPI}/`, fetch: fetchMock as typeof fetch } }
  }

  it('posts to Strapi as the visitor', async () => {
    const { fetchMock, deps } = setup(() => Response.json({ data: { ok: true } }))
    const result = await sendContactMessage(body, { ip: '203.0.113.7', userAgent: 'Firefox', acceptLanguage: 'fr' }, deps)
    expect(result).toEqual({ ok: true })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toBe(`${STRAPI}/api/contact`)
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual(body)
    expect(init?.headers).toMatchObject({
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.7',
      'user-agent': 'Firefox',
      'accept-language': 'fr',
    })
    expect(init?.headers).not.toHaveProperty('authorization')
  })

  it('passes Strapi field errors on', async () => {
    const { deps } = setup(() =>
      strapiError(400, 'ValidationError', 'Please check the form', {
        errors: [{ path: ['message'], message: 'Your message needs at least 10 characters', name: 'ValidationError' }],
      }),
    )
    expect(await sendContactMessage(body, {}, deps)).toMatchObject({
      kind: 'validation',
      fieldErrors: [{ path: ['message'], message: 'Your message needs at least 10 characters' }],
    })
  })

  it('reads Retry-After on a 429', async () => {
    const { deps } = setup(() => strapiError(429, 'RateLimitError', 'Too many', { retryAfter: 100 }, { 'retry-after': '420' }))
    expect(await sendContactMessage(body, {}, deps)).toMatchObject({ kind: 'rate-limited', retryAfter: 420 })
  })

  it('answers the generic error when Strapi is down or answers garbage', async () => {
    const down = setup(() => Promise.reject(new TypeError('fetch failed')))
    expect(await sendContactMessage(body, {}, down.deps)).toEqual({ ok: false, kind: 'error', message: GENERIC_CONTACT_ERROR })
    const html = setup(() => new Response('<html>Bad gateway</html>', { status: 502 }))
    expect(await sendContactMessage(body, {}, html.deps)).toEqual({ ok: false, kind: 'error', message: GENERIC_CONTACT_ERROR })
  })
})
