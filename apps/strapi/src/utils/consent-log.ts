/**
 * Proof of consent (POST /api/consent, src/api/consent-record): an optional
 * log of the choices made in the site's cookie banner. Off unless
 * CONSENT_LOG=true. A record holds the visitor's random id (from the consent
 * cookie, not tied to an account), the policy version, the choices and the
 * time; the IP only as a keyed hash, and only with CONSENT_LOG_IP=hash.
 * Records older than CONSENT_LOG_RETENTION_DAYS are deleted as new ones come
 * in. See README "Cookie consent and analytics".
 */
import type { Limit } from './contact';

type Env = Record<string, string | undefined>;

export interface ConsentLogConfig {
  enabled: boolean;
  /** Keep the IP's keyed hash (CONSENT_LOG_IP=hash); otherwise no IP at all. */
  hashIp: boolean;
  /** Key of the IP hash (CONTACT_IP_SALT, else APP_KEYS), the contact form's. */
  ipSalt: string;
  /** Days a record is kept; 0 keeps them forever. */
  retentionDays: number;
  /** Requests per IP and per replica (memory). */
  rateLimit: Limit;
}

function nonNegativeInt(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${key} must be a whole number (got "${raw}")`);
  return value;
}

export function consentLogConfig(env: Env): ConsentLogConfig {
  const ip = (env.CONSENT_LOG_IP ?? 'none').trim();
  if (ip !== 'none' && ip !== 'hash') throw new Error(`CONSENT_LOG_IP must be "none" or "hash" (got "${ip}")`);
  return {
    enabled: env.CONSENT_LOG === 'true',
    hashIp: ip === 'hash',
    ipSalt: env.CONTACT_IP_SALT || env.APP_KEYS || '',
    // 13 months: the longest a consent should be relied on (CNIL), and some margin to prove it.
    retentionDays: nonNegativeInt(env, 'CONSENT_LOG_RETENTION_DAYS', 395),
    rateLimit: {
      max: nonNegativeInt(env, 'CONSENT_LOG_RATE_LIMIT_MAX', 20),
      window: nonNegativeInt(env, 'CONSENT_LOG_RATE_LIMIT_WINDOW', 600),
    },
  };
}

export interface ConsentRecordInput {
  consentId: string;
  policyVersion: number;
  preferences: boolean;
  analytics: boolean;
  marketing: boolean;
  /** The browser sent Global Privacy Control. */
  gpc: boolean;
  /** The site locale of the page (the request body's `locale`). */
  pageLocale: string | null;
}

const ID = /^[A-Za-z0-9_-]{8,64}$/;
const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The request body, checked: null when it is not a consent record. */
export function parseConsentRecord(body: unknown): ConsentRecordInput | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const choices = b.choices as Record<string, unknown> | undefined;
  if (typeof b.id !== 'string' || !ID.test(b.id)) return null;
  if (typeof b.version !== 'number' || !Number.isInteger(b.version) || b.version < 1 || b.version > 1_000_000) return null;
  if (typeof choices !== 'object' || choices === null) return null;
  const flags = ['preferences', 'analytics', 'marketing'] as const;
  if (!flags.every((flag) => typeof choices[flag] === 'boolean')) return null;
  if (b.gpc !== undefined && typeof b.gpc !== 'boolean') return null;
  if (b.locale !== undefined && b.locale !== null && (typeof b.locale !== 'string' || !LOCALE.test(b.locale))) return null;
  return {
    consentId: b.id,
    policyVersion: b.version,
    preferences: choices.preferences as boolean,
    analytics: choices.analytics as boolean,
    marketing: choices.marketing as boolean,
    gpc: b.gpc === true,
    pageLocale: typeof b.locale === 'string' ? b.locale : null,
  };
}

/** Records created before this are past retention; null when they are kept forever. */
export function retentionCutoff(retentionDays: number, now = Date.now()): Date | null {
  return retentionDays > 0 ? new Date(now - retentionDays * 24 * 60 * 60 * 1000) : null;
}
