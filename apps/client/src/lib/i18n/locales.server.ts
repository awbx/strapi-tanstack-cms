import '@tanstack/react-start/server-only'

import { strapiInternalUrl } from '@/lib/session/session.server'

import { FALLBACK_LOCALE_CONFIG, parseStrapiLocales, setLocaleConfig, type LocaleConfig } from './locales'

/*
 * Strapi's locales (`GET /api/i18n/locales`, public), cached in memory for a
 * few minutes: a locale added in the admin shows up within TTL_MS. Fetched
 * without the visitor's session (the list is the same for everyone). When
 * Strapi cannot answer, the last list is kept; before any list, the
 * one-language fallback, retried sooner.
 */
const TTL_MS = 5 * 60 * 1000
const RETRY_MS = 15 * 1000
const TIMEOUT_MS = 5 * 1000

interface Cache {
  config: LocaleConfig
  expires: number
  fresh: boolean
}

let cache: Cache | undefined
let inflight: Promise<LocaleConfig> | undefined

async function fetchLocales(fetchImpl: typeof fetch): Promise<LocaleConfig | null> {
  const response = await fetchImpl(`${strapiInternalUrl().replace(/\/+$/, '')}/api/i18n/locales`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`GET /api/i18n/locales answered ${response.status}`)
  return parseStrapiLocales(await response.json())
}

/** The site's languages, cached; also what the router matches URLs against (setLocaleConfig). */
export async function loadLocaleConfig({ now = Date.now(), fetchImpl = fetch }: { now?: number; fetchImpl?: typeof fetch } = {}): Promise<LocaleConfig> {
  if (cache && cache.expires > now) return cache.config
  inflight ??= (async () => {
    try {
      const config = await fetchLocales(fetchImpl)
      if (!config) throw new Error('GET /api/i18n/locales returned no locale')
      cache = { config, expires: now + TTL_MS, fresh: true }
    } catch (error) {
      console.warn('[i18n] Could not read the locales from Strapi:', error instanceof Error ? error.message : error)
      cache = { config: cache?.fresh ? cache.config : FALLBACK_LOCALE_CONFIG, expires: now + RETRY_MS, fresh: !!cache?.fresh }
    } finally {
      inflight = undefined
    }
    setLocaleConfig(cache.config)
    return cache.config
  })()
  return inflight
}

/** Tests only. */
export function resetLocaleCache() {
  cache = undefined
  inflight = undefined
}
