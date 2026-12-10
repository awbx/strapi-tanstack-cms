import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-start/server-only', () => ({}))
vi.mock('@/lib/session/session.server', () => ({ strapiInternalUrl: () => 'http://strapi.internal:1337/' }))

const { loadLocaleConfig, resetLocaleCache } = await import('./locales.server')
const { FALLBACK_LOCALE_CONFIG, getLocaleConfig, setLocaleConfig } = await import('./locales')

const strapiLocales = [
  { code: 'en', name: 'English (en)', isDefault: true },
  { code: 'fr', name: 'French (fr)', isDefault: false },
]
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

afterEach(() => {
  resetLocaleCache()
  setLocaleConfig(FALLBACK_LOCALE_CONFIG)
  vi.restoreAllMocks()
})

describe('loadLocaleConfig', () => {
  it("reads Strapi's public list and hands it to the router", async () => {
    const fetchImpl = answer(strapiLocales)
    const config = await loadLocaleConfig({ fetchImpl, now: 0 })
    expect(fetchImpl).toHaveBeenCalledWith('http://strapi.internal:1337/api/i18n/locales', expect.objectContaining({ headers: { accept: 'application/json' } }))
    expect(config.locales.map((l) => l.code)).toEqual(['en', 'fr'])
    expect(getLocaleConfig()).toBe(config)
  })

  it('is cached for minutes, then read again', async () => {
    const fetchImpl = answer(strapiLocales)
    await loadLocaleConfig({ fetchImpl, now: 0 })
    await loadLocaleConfig({ fetchImpl, now: 4 * 60 * 1000 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await loadLocaleConfig({ fetchImpl, now: 6 * 60 * 1000 })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('shares one request between concurrent callers', async () => {
    const fetchImpl = answer(strapiLocales)
    await Promise.all([loadLocaleConfig({ fetchImpl, now: 0 }), loadLocaleConfig({ fetchImpl, now: 0 })])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('keeps the last list when Strapi fails, and the one-language fallback before any', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await loadLocaleConfig({ fetchImpl: answer({ error: { status: 403 } }, 403), now: 0 })).toBe(FALLBACK_LOCALE_CONFIG)
    // Retried soon, not after the whole TTL.
    const good = await loadLocaleConfig({ fetchImpl: answer(strapiLocales), now: 20 * 1000 })
    expect(good.locales).toHaveLength(2)
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await loadLocaleConfig({ fetchImpl: down, now: 10 * 60 * 1000 })).toBe(good)
  })
})
