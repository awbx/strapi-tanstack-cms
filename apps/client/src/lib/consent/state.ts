/*
 * What the consent cookie, GPC and the settings add up to: the choices in
 * force and whether the banner asks. Pure, shared by the server render and
 * the browser.
 */
import { ALL_DENIED, ALL_GRANTED, isCurrent, parseConsent, type ConsentChoices, type StoredConsent } from './cookie'

export interface ConsentInput {
  /** Consent is managed: FEATURES.consent on and the banner enabled in Strapi. */
  managed: boolean
  policyVersion: number
  /** The `cms_consent` cookie's value. */
  cookie: string | null
  /** Global Privacy Control (Sec-GPC header, navigator.globalPrivacyControl). */
  gpc: boolean
  now?: number
}

export interface ConsentResolution {
  managed: boolean
  /** The visitor's answer for this policy version, if any. */
  stored: StoredConsent | null
  gpc: boolean
  /** The choices in force. */
  choices: ConsentChoices
  /** No answer yet (and no GPC answering for the visitor): the banner shows. */
  needsAnswer: boolean
}

export function resolveConsent({ managed, policyVersion, cookie, gpc, now }: ConsentInput): ConsentResolution {
  if (!managed) return { managed, stored: null, gpc, choices: ALL_GRANTED, needsAnswer: false }
  const parsed = parseConsent(cookie)
  const stored = isCurrent(parsed, policyVersion, now) ? parsed : null
  if (stored) return { managed, stored, gpc, choices: stored.choices, needsAnswer: false }
  // GPC is a "Reject all" given in advance: no banner, analytics and marketing off.
  return { managed, stored: null, gpc, choices: ALL_DENIED, needsAnswer: !gpc }
}
