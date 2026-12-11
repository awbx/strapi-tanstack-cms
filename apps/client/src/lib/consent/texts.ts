/*
 * The banner's and dialog's texts and the policy version, from Strapi's
 * Cookie consent single type in the page's language. The UI catalogs'
 * words (lib/i18n, `consent.*`) stand in for anything missing (no entry
 * yet: a fresh database with SKIP_SEED, or a locale editors have not
 * translated).
 */
import { getTranslator, type Translator } from '@/lib/i18n/translate'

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

/** The defaults in `t`'s language. */
export function consentDefaults(t: Translator): ConsentSettings {
  const category = (key: ConsentCategory) => ({ title: t(`consent.categories.${key}.title`), description: t(`consent.categories.${key}.description`) })
  return {
    enabled: true,
    policyVersion: 1,
    title: t('consent.title'),
    text: t('consent.text'),
    privacyLink: null,
    categories: {
      necessary: category('necessary'),
      preferences: category('preferences'),
      analytics: category('analytics'),
      marketing: category('marketing'),
    },
    acceptAllLabel: t('consent.acceptAll'),
    rejectAllLabel: t('consent.rejectAll'),
    customizeLabel: t('consent.customize'),
    saveLabel: t('consent.save'),
    settingsTitle: t('consent.settingsTitle'),
    settingsLinkLabel: t('consent.settingsLink'),
    alwaysOnLabel: t('consent.alwaysOn'),
    gpcNotice: t('consent.gpc'),
    videoNotice: t('consent.video'),
    loadVideoLabel: t('consent.loadVideo'),
  }
}

export const DEFAULT_CONSENT_SETTINGS: ConsentSettings = consentDefaults(getTranslator('en'))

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

/** Strapi's entry over the defaults (the page language's: `consentDefaults(t)`). */
export function consentSettingsFrom(entry: CookieConsentEntry | null | undefined, d: ConsentSettings = DEFAULT_CONSENT_SETTINGS): ConsentSettings {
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
