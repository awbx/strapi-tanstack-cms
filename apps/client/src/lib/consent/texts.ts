/*
 * The banner's and dialog's texts and the policy version, from Strapi's
 * Cookie consent single type in the page's language. English defaults stand
 * in for anything missing (no entry yet: a fresh database with SKIP_SEED).
 */
import type { ConsentCategory } from './cookie'

export interface ConsentCategoryText {
  title: string
  description: string
}

export interface ConsentSettings {
  /** Editors can switch the banner off (no consent asked: everything loads). */
  enabled: boolean
  policyVersion: number
  title: string
  /** Tiptap JSON (inline preset) or plain text. */
  text: unknown
  privacyLink: { text: string; url: string; newTab: boolean } | null
  categories: Record<ConsentCategory, ConsentCategoryText>
  acceptAllLabel: string
  rejectAllLabel: string
  customizeLabel: string
  saveLabel: string
  settingsTitle: string
  settingsLinkLabel: string
  alwaysOnLabel: string
  gpcNotice: string
  videoNotice: string
  loadVideoLabel: string
}

export const DEFAULT_CONSENT_SETTINGS: ConsentSettings = {
  enabled: true,
  policyVersion: 1,
  title: 'Cookies on this site',
  text: 'We use cookies that the site needs to work. With your permission we would also like to remember your preferences, measure how the site is used and show embedded videos, which set cookies of their own.',
  privacyLink: null,
  categories: {
    necessary: { title: 'Strictly necessary', description: 'Needed for the site to work: sign-in, language, security and this choice.' },
    preferences: { title: 'Preferences', description: 'Remember choices such as an announcement you dismissed.' },
    analytics: { title: 'Analytics', description: 'Count visits and pages read, to improve the site.' },
    marketing: { title: 'Marketing and embedded content', description: 'Content from other sites, such as YouTube videos, which may track you.' },
  },
  acceptAllLabel: 'Accept all',
  rejectAllLabel: 'Reject all',
  customizeLabel: 'Customize',
  saveLabel: 'Save choices',
  settingsTitle: 'Cookie settings',
  settingsLinkLabel: 'Cookie settings',
  alwaysOnLabel: 'Always on',
  gpcNotice: 'Your browser sends a Global Privacy Control signal, so analytics and marketing start switched off.',
  videoNotice: 'This video is hosted by YouTube, which sets cookies when it loads.',
  loadVideoLabel: 'Load video (sets cookies)',
}

/** The Strapi entry, as far as the site reads it (every field optional: older entries, partial populate). */
export interface CookieConsentEntry {
  enabled?: boolean | null
  policyVersion?: number | null
  title?: string | null
  text?: unknown
  privacyLink?: { text?: string | null; url?: string | null; newTab?: boolean | null } | null
  categories?: ReadonlyArray<{ category?: string | null; title?: string | null; description?: string | null }> | null
  acceptAllLabel?: string | null
  rejectAllLabel?: string | null
  customizeLabel?: string | null
  saveLabel?: string | null
  settingsTitle?: string | null
  settingsLinkLabel?: string | null
  alwaysOnLabel?: string | null
  gpcNotice?: string | null
  videoNotice?: string | null
  loadVideoLabel?: string | null
}

const LABELS = [
  'title',
  'acceptAllLabel',
  'rejectAllLabel',
  'customizeLabel',
  'saveLabel',
  'settingsTitle',
  'settingsLinkLabel',
  'alwaysOnLabel',
  'gpcNotice',
  'videoNotice',
  'loadVideoLabel',
] as const

/** Strapi's entry over the defaults. */
export function consentSettingsFrom(entry: CookieConsentEntry | null | undefined): ConsentSettings {
  const d = DEFAULT_CONSENT_SETTINGS
  if (!entry) return d
  const settings: ConsentSettings = {
    ...d,
    enabled: entry.enabled ?? true,
    policyVersion: Number.isInteger(entry.policyVersion) && entry.policyVersion! >= 1 ? entry.policyVersion! : 1,
    text: entry.text ?? d.text,
    privacyLink: entry.privacyLink?.url ? { text: entry.privacyLink.text || entry.privacyLink.url, url: entry.privacyLink.url, newTab: !!entry.privacyLink.newTab } : null,
    categories: { ...d.categories },
  }
  for (const key of LABELS) {
    const value = entry[key]
    if (typeof value === 'string' && value.trim()) settings[key] = value
  }
  for (const item of entry.categories ?? []) {
    const category = item.category as ConsentCategory
    if (!(category in d.categories) || !item.title) continue
    settings.categories[category] = { title: item.title, description: item.description ?? '' }
  }
  return settings
}
