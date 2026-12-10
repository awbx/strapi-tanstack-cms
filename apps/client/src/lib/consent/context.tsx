/*
 * The consent store: the choices in force, the banner and the settings
 * dialog, for the whole page. `useConsent()` reads it anywhere;
 * `<ConsentGate>` renders its children only once a category is allowed.
 *
 * The server render starts from the request's cookie and Sec-GPC (root
 * loader), so the banner and gated content are right in the HTML. After
 * hydration the browser's own cookie and navigator.globalPrivacyControl are
 * read again: a page served from a cache, or a GPC sent by the browser only
 * to scripts, is corrected at once.
 *
 * Without a provider (FEATURES.consent off) consent is not managed: every
 * category counts as allowed and nothing asks.
 */
import * as React from 'react'

import { runtimeConfig } from '@/lib/app-config'
import { BANNER_COOKIE } from '@/lib/banner-dismissal'
import { ALL_DENIED, ALL_GRANTED, newConsentId, readBrowserConsent, writeConsentCookie, type ConsentCategory, type ConsentChoices, type StoredConsent } from './cookie'
import { deleteCookies } from './delete-cookies'
import { resolveConsent, type ConsentResolution } from './state'
import { DEFAULT_CONSENT_SETTINGS, type ConsentSettings } from './texts'

export interface ConsentApi {
  /** Consent is managed here (feature on, banner enabled in Strapi). */
  managed: boolean
  /** The choices in force (all true when consent is not managed). */
  choices: ConsentChoices
  /** Whether a category is allowed; `necessary` always is. */
  has: (category: ConsentCategory) => boolean
  /** The visitor answered for this policy version. */
  decided: boolean
  /** The browser sends Global Privacy Control. */
  gpc: boolean
  /** The banner is showing (no answer yet). */
  bannerOpen: boolean
  settingsOpen: boolean
  settings: ConsentSettings
  acceptAll: () => void
  rejectAll: () => void
  save: (choices: ConsentChoices) => void
  /** Opens the settings dialog ("Cookie settings" in the footer). */
  openSettings: () => void
  setSettingsOpen: (open: boolean) => void
  /** What had focus when the dialog was opened, to return focus to. */
  settingsOpener: { readonly current: Element | null }
}

const noop = () => {}

const UNMANAGED: ConsentApi = {
  managed: false,
  choices: ALL_GRANTED,
  has: () => true,
  decided: true,
  gpc: false,
  bannerOpen: false,
  settingsOpen: false,
  settings: DEFAULT_CONSENT_SETTINGS,
  acceptAll: noop,
  rejectAll: noop,
  save: noop,
  openSettings: noop,
  setSettingsOpen: noop,
  settingsOpener: { current: null },
}

const ConsentContext = React.createContext<ConsentApi>(UNMANAGED)

/** The consent store. Outside a provider: not managed, everything allowed. */
export function useConsent(): ConsentApi {
  return React.useContext(ConsentContext)
}

/** Cookies each category sets on this site, deleted when it is withdrawn (analytics cookies: lib/analytics). */
const CATEGORY_COOKIES: Partial<Record<ConsentCategory, (name: string) => boolean>> = {
  preferences: (name) => name === BANNER_COOKIE,
}

async function logConsent(consent: StoredConsent, gpc: boolean, locale: string) {
  if (!runtimeConfig().CONSENT_LOG) return
  try {
    const { recordConsentFn } = await import('./log')
    await recordConsentFn({ data: { id: consent.id, version: consent.policyVersion, choices: consent.choices, gpc, locale } })
  } catch {
    // A lost proof never blocks the visitor.
  }
}

export interface ConsentProviderProps {
  /** FEATURES.consent; Strapi's `enabled` is in `settings`. */
  enabled: boolean
  settings: ConsentSettings
  /** The request's `cms_consent` cookie and GPC (root loader). */
  cookie: string | null
  gpc: boolean
  locale: string
  children: React.ReactNode
}

export function ConsentProvider({ enabled, settings, cookie, gpc, locale, children }: ConsentProviderProps) {
  const managed = enabled && settings.enabled
  const { policyVersion } = settings
  const [input, setInput] = React.useState({ cookie, gpc })
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const settingsOpener = React.useRef<Element | null>(null)

  // The browser's own view, after hydration (cached pages, GPC from scripts).
  React.useEffect(() => {
    const browser = readBrowserConsent()
    setInput((current) => {
      const gpc = current.gpc || browser.gpc
      return current.cookie === browser.cookie && current.gpc === gpc ? current : { cookie: browser.cookie, gpc }
    })
  }, [])

  const resolution: ConsentResolution = React.useMemo(
    () => resolveConsent({ managed, policyVersion, cookie: input.cookie, gpc: input.gpc }),
    [managed, policyVersion, input],
  )

  const save = React.useCallback(
    (choices: ConsentChoices) => {
      if (!managed) return
      const consent: StoredConsent = {
        policyVersion,
        timestamp: Date.now(),
        choices: { ...choices },
        id: resolution.stored?.id ?? newConsentId(),
      }
      writeConsentCookie(consent)
      // Withdrawn (or never given): this site's own cookies of the category go.
      for (const [category, match] of Object.entries(CATEGORY_COOKIES)) {
        if (!choices[category as keyof ConsentChoices]) deleteCookies(match)
      }
      setInput((current) => ({ ...current, cookie: readBrowserConsent().cookie }))
      setSettingsOpen(false)
      void logConsent(consent, input.gpc, locale)
    },
    [managed, policyVersion, resolution, input.gpc, locale],
  )

  const api = React.useMemo<ConsentApi>(() => {
    if (!managed) return { ...UNMANAGED, settings }
    const { choices } = resolution
    return {
      managed,
      choices,
      has: (category) => category === 'necessary' || choices[category],
      decided: !!resolution.stored,
      gpc: resolution.gpc,
      bannerOpen: resolution.needsAnswer,
      settingsOpen,
      settings,
      acceptAll: () => save(ALL_GRANTED),
      rejectAll: () => save(ALL_DENIED),
      save,
      openSettings: () => {
        settingsOpener.current = typeof document === 'undefined' ? null : document.activeElement
        setSettingsOpen(true)
      },
      setSettingsOpen,
      settingsOpener,
    }
  }, [managed, resolution, settingsOpen, settings, save])

  return <ConsentContext.Provider value={api}>{children}</ConsentContext.Provider>
}

export interface ConsentGateProps {
  category: ConsentCategory
  children: React.ReactNode
  /** Rendered until the category is allowed (a placeholder). */
  fallback?: React.ReactNode
}

/** Its children once `category` is allowed, `fallback` until then. */
export function ConsentGate({ category, children, fallback = null }: ConsentGateProps) {
  const { has } = useConsent()
  return <>{has(category) ? children : fallback}</>
}
