/*
 * The visitor's cookie choices, in a first-party cookie the server reads too
 * (`cms_consent`): the server render already knows whether to show the
 * banner and which gated content to render, so nothing flashes on hydration.
 * Not httpOnly: the browser writes it when the visitor chooses.
 *
 * Value: `1.<policy version>.<unix seconds>.<granted>.<id>`
 *   - `1`: this format's version.
 *   - policy version: Strapi's Cookie consent `policyVersion` the visitor
 *     answered; a higher one in Strapi asks again.
 *   - granted: the optional categories allowed, one letter each (`p`
 *     preferences, `a` analytics, `m` marketing), `-` for none.
 *   - id: a random id, the visitor's anonymous key in the consent log
 *     (CONSENT_LOG); nothing else uses it.
 */
import { createIsomorphicFn } from '@tanstack/react-start'

export const CONSENT_COOKIE = 'cms_consent'
/** Six months: then the visitor is asked again (CNIL recommends at most 13 months). */
export const CONSENT_MAX_AGE = 60 * 60 * 24 * 182

export const CONSENT_CATEGORIES = ['necessary', 'preferences', 'analytics', 'marketing'] as const
export type ConsentCategory = (typeof CONSENT_CATEGORIES)[number]
/** The categories a visitor can refuse (necessary is always on). */
export type OptionalCategory = Exclude<ConsentCategory, 'necessary'>
export const OPTIONAL_CATEGORIES: readonly OptionalCategory[] = ['preferences', 'analytics', 'marketing']

export type ConsentChoices = Record<OptionalCategory, boolean>

export interface StoredConsent {
  policyVersion: number
  /** When the visitor chose, in milliseconds (rounded to the second). */
  timestamp: number
  choices: ConsentChoices
  id: string
}

const LETTERS: Record<OptionalCategory, string> = { preferences: 'p', analytics: 'a', marketing: 'm' }
const FORMAT = '1'

export const ALL_GRANTED: ConsentChoices = { preferences: true, analytics: true, marketing: true }
export const ALL_DENIED: ConsentChoices = { preferences: false, analytics: false, marketing: false }

function encodeChoices(choices: ConsentChoices) {
  return OPTIONAL_CATEGORIES.filter((category) => choices[category]).map((category) => LETTERS[category]).join('') || '-'
}

export function serializeConsent(consent: StoredConsent): string {
  return [FORMAT, consent.policyVersion, Math.floor(consent.timestamp / 1000), encodeChoices(consent.choices), consent.id].join('.')
}

/** The cookie's value, or null when it is missing or not in this format. */
export function parseConsent(value: string | null | undefined): StoredConsent | null {
  if (!value) return null
  const match = /^1\.(\d{1,7})\.(\d{1,12})\.(-|p?a?m?)\.([A-Za-z0-9_-]{8,64})$/.exec(value)
  if (!match || match[3] === '') return null
  const granted = match[3]!
  return {
    policyVersion: Number(match[1]),
    timestamp: Number(match[2]) * 1000,
    choices: {
      preferences: granted.includes('p'),
      analytics: granted.includes('a'),
      marketing: granted.includes('m'),
    },
    id: match[4]!,
  }
}

/** The stored answer still holds: given for this policy version, and not older than the cookie's lifetime. */
export function isCurrent(consent: StoredConsent | null, policyVersion: number, now = Date.now()): consent is StoredConsent {
  return !!consent && consent.policyVersion === policyVersion && now - consent.timestamp < CONSENT_MAX_AGE * 1000
}

/** A random id for the consent log (URL-safe, 16 characters). */
export function newConsentId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** `Sec-GPC: 1`: the browser asks not to be tracked or have data sold (Global Privacy Control). */
export function gpcFromHeader(value: string | null | undefined) {
  return value?.trim() === '1'
}

/**
 * What a rendered page depends on, for a shared page cache: the policy
 * version and choices (not the time or id, so there are few variants), or,
 * with no answer yet, whether the browser sent GPC (which answers for it).
 */
export function consentCacheKey(cookie: string | null | undefined, gpcHeader?: string | null): string {
  const consent = parseConsent(cookie)
  if (consent) return `${consent.policyVersion}.${encodeChoices(consent.choices)}`
  return gpcFromHeader(gpcHeader) ? 'gpc' : ''
}

export interface ConsentRequest {
  /** The `cms_consent` cookie's value. */
  cookie: string | null
  /** The browser sent Global Privacy Control. */
  gpc: boolean
}

function readCookie(header: string, name: string) {
  for (const pair of header.split(';')) {
    const [key, ...value] = pair.trim().split('=')
    if (key === name) return decodeURIComponent(value.join('='))
  }
  return null
}

/** The cookie and GPC: from the request on the server, from the browser in the browser. */
export const readConsentRequest = createIsomorphicFn()
  .server(async (): Promise<ConsentRequest> => {
    const { getCookie, getRequestHeader } = await import('@tanstack/react-start/server')
    return { cookie: getCookie(CONSENT_COOKIE) ?? null, gpc: gpcFromHeader(getRequestHeader('sec-gpc')) }
  })
  .client(async (): Promise<ConsentRequest> => readBrowserConsent())

export function readBrowserConsent(): ConsentRequest {
  return {
    cookie: readCookie(document.cookie, CONSENT_COOKIE),
    gpc: (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true,
  }
}

export function writeConsentCookie(consent: StoredConsent) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${CONSENT_COOKIE}=${serializeConsent(consent)}; Path=/; Max-Age=${CONSENT_MAX_AGE}; SameSite=Lax${secure}`
}
