/**
 * The contact form's rules, free of Strapi so they are unit-tested
 * (contact.test.ts): configuration from the environment, the IP hash, spam
 * signals, the in-memory attempt limiter, the sliding-window retry time and
 * the emails. The controller (src/api/contact-message) puts them together.
 */
import crypto from 'node:crypto';
import net from 'node:net';

import { countLinks, type ContactRequest } from '@cms/strapi-schemas/contact';

type Env = Record<string, string | undefined>;

export interface Limit {
  /** Requests allowed in the window; 0 turns the limit off. */
  max: number;
  /** Window length in seconds. */
  window: number;
}

export interface ContactConfig {
  /** Team addresses notified of each message (CONTACT_TO_EMAIL, comma-separated); none: no email. */
  toEmail: string[];
  /** Fixed acknowledgement to the sender (CONTACT_SEND_ACK=true). */
  sendAck: boolean;
  /** Key of the IP hash (CONTACT_IP_SALT, else APP_KEYS). Same on every replica. */
  ipSalt: string;
  rateLimit: {
    /** Stored messages per IP (database, every replica). */
    ip: Limit;
    /** Stored messages per sender email (database, every replica). */
    email: Limit;
    /** Any request, valid or not, per IP and per replica (memory): the cheap first line. */
    attempts: Limit;
  };
  /** Faster than this from the form appearing to its submission is a bot. */
  minFillMs: number;
  /** More links than this in the message is spam. */
  maxLinks: number;
  /** Largest request body accepted on POST /api/contact. */
  maxBodyBytes: number;
  /** Cloudflare Turnstile secret: when set, every message needs a valid token. */
  turnstileSecret?: string;
  /** Strapi's public URL, for the admin link in the notification. */
  publicUrl?: string;
  /**
   * Days contact messages and lead form submissions are kept
   * (CONTACT_RETENTION_DAYS, default 365); 0 keeps them forever. A daily cron
   * deletes older ones (src/api/privacy).
   */
  retentionDays: number;
}

function nonNegativeInt(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${key} must be a whole number (got "${raw}")`);
  return value;
}

export function contactConfig(env: Env): ContactConfig {
  const ipSalt = env.CONTACT_IP_SALT || env.APP_KEYS;
  if (!ipSalt) throw new Error('CONTACT_IP_SALT or APP_KEYS must be set (key of the contact form IP hash)');
  const ipWindow = nonNegativeInt(env, 'CONTACT_RATE_LIMIT_IP_WINDOW', 600);
  return {
    toEmail: (env.CONTACT_TO_EMAIL ?? '')
      .split(',')
      .map((address) => address.trim())
      .filter(Boolean),
    sendAck: env.CONTACT_SEND_ACK === 'true',
    ipSalt,
    rateLimit: {
      ip: { max: nonNegativeInt(env, 'CONTACT_RATE_LIMIT_IP_MAX', 5), window: ipWindow },
      email: {
        max: nonNegativeInt(env, 'CONTACT_RATE_LIMIT_EMAIL_MAX', 3),
        window: nonNegativeInt(env, 'CONTACT_RATE_LIMIT_EMAIL_WINDOW', 3600),
      },
      attempts: { max: nonNegativeInt(env, 'CONTACT_RATE_LIMIT_ATTEMPTS_MAX', 20), window: ipWindow },
    },
    minFillMs: nonNegativeInt(env, 'CONTACT_MIN_FILL_SECONDS', 3) * 1000,
    maxLinks: nonNegativeInt(env, 'CONTACT_MAX_LINKS', 3),
    maxBodyBytes: nonNegativeInt(env, 'CONTACT_MAX_BODY_BYTES', 16 * 1024),
    turnstileSecret: env.TURNSTILE_SECRET_KEY || undefined,
    publicUrl: env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, '') : undefined,
    retentionDays: nonNegativeInt(env, 'CONTACT_RETENTION_DAYS', 365),
  };
}

// ─── Client IP ────────────────────────────────────────────────────────────────

/** Expands an IPv6 address to its 8 groups. */
function ipv6Groups(ip: string): string[] {
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = ip.includes('::') && tail ? tail.split(':') : [];
  const missing = 8 - left.length - right.length;
  return [...left, ...Array(Math.max(missing, 0)).fill('0'), ...right].map((group) => group.toLowerCase().replace(/^0+(?=.)/, ''));
}

/**
 * What the limits count: the IPv4 address, or the /64 of an IPv6 one (one
 * subscriber usually holds a whole /64, so per-address limits would be moot).
 */
export function ipKey(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const address = ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '').replace(/%.*$/, '');
  if (net.isIPv6(address)) return `${ipv6Groups(address).slice(0, 4).join(':')}::/64`;
  return address;
}

/** Keyed SHA-256 (HMAC) of the IP key: equal for one visitor, never reversible to the address. */
export function hashIp(ip: string | undefined, salt: string): string {
  return crypto.createHmac('sha256', salt).update(ipKey(ip)).digest('hex');
}

// ─── Spam signals ─────────────────────────────────────────────────────────────

export type SpamReason = 'honeypot' | 'too-fast' | 'no-timing' | 'too-many-links';

/** Why the message looks automated, or null. Spam is stored (status spam) and never emailed. */
export function spamReason(input: Pick<ContactRequest, 'website' | 'elapsedMs' | 'message' | 'subject'>, config: Pick<ContactConfig, 'minFillMs' | 'maxLinks'>): SpamReason | null {
  if (input.website && input.website.trim() !== '') return 'honeypot';
  if (config.minFillMs > 0) {
    if (input.elapsedMs === undefined) return 'no-timing';
    if (input.elapsedMs < config.minFillMs) return 'too-fast';
  }
  if (countLinks(`${input.subject ?? ''} ${input.message}`) > config.maxLinks) return 'too-many-links';
  return null;
}

// ─── Turnstile ────────────────────────────────────────────────────────────────

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare Turnstile's verdict on a token (false on any failure; `warn` gets the reason). Contact form and form builder. */
export async function verifyTurnstile(secret: string, token: string | undefined, ip: string | undefined, warn: (message: string) => void = () => undefined): Promise<boolean> {
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
    const response = await fetch(TURNSTILE_VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch (error) {
    warn(`Turnstile verification failed: ${(error as Error).message}`);
    return false;
  }
}

// ─── Rate limits ──────────────────────────────────────────────────────────────

/**
 * Seconds until a sliding window has room again, given the request times in
 * it (any order): the `max`-th newest has to leave the window. 0 when there is
 * room now.
 */
export function retryAfterSeconds(times: Date[], limit: Limit, now = Date.now()): number {
  if (limit.max === 0 || times.length < limit.max) return 0;
  const newestFirst = times.map((time) => time.getTime()).sort((a, b) => b - a);
  const leaves = newestFirst[limit.max - 1] + limit.window * 1000;
  return Math.max(1, Math.ceil((leaves - now) / 1000));
}

/**
 * Per-process sliding window over every request (invalid ones included), so
 * a flood is turned away before it costs a body parse or a query. Bounded:
 * past `maxKeys` the oldest keys are dropped.
 */
export function createAttemptLimiter(limit: Limit, maxKeys = 10_000) {
  const hits = new Map<string, number[]>();
  return {
    /** Records a request; returns the seconds to wait when it is over the limit, else 0. */
    hit(key: string, now = Date.now()): number {
      if (limit.max === 0) return 0;
      const since = now - limit.window * 1000;
      const recent = (hits.get(key) ?? []).filter((time) => time > since);
      if (recent.length >= limit.max) {
        hits.set(key, recent);
        return Math.max(1, Math.ceil((recent[recent.length - limit.max] + limit.window * 1000 - now) / 1000));
      }
      recent.push(now);
      hits.delete(key);
      hits.set(key, recent);
      while (hits.size > maxKeys) hits.delete(hits.keys().next().value as string);
      return 0;
    },
    reset() {
      hits.clear();
    },
  };
}

// ─── Emails ───────────────────────────────────────────────────────────────────

export interface StoredMessage {
  documentId: string;
  name: string;
  email: string;
  company?: string | null;
  subject?: string | null;
  message: string;
  pagePath?: string | null;
  pageLocale?: string | null;
  createdAt?: string | Date;
}

const oneLine = (value: string, max: number) => {
  const flat = value.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * The HTML part, given explicitly: the nodemailer provider otherwise sends the
 * text as HTML as it is, and whatever the sender typed would become markup.
 */
const htmlOf = (text: string) =>
  `<pre style="font-family: inherit; white-space: pre-wrap; margin: 0">${escapeHtml(text)}</pre>`;

/**
 * The team's notification: the text as typed, and the same text escaped as
 * the HTML part (nothing the sender typed becomes markup or a link that looks
 * like ours). Reply-To the sender.
 */
export function notificationEmail(message: StoredMessage, publicUrl?: string) {
  const lines = [
    'New message from the contact form.',
    '',
    `Name:    ${oneLine(message.name, 100)}`,
    `Email:   ${message.email}`,
    ...(message.company ? [`Company: ${oneLine(message.company, 120)}`] : []),
    ...(message.subject ? [`Subject: ${oneLine(message.subject, 150)}`] : []),
    ...(message.pagePath ? [`Page:    ${message.pagePath}${message.pageLocale ? ` (${message.pageLocale})` : ''}`] : []),
    '',
    'Message:',
    '',
    message.message,
    '',
    '--',
    'Reply to this email to answer the sender.',
    ...(publicUrl
      ? [`In the admin: ${publicUrl}/admin/content-manager/collection-types/api::contact-message.contact-message/${message.documentId}`]
      : []),
  ];
  const topic = message.subject ? oneLine(message.subject, 80) : 'New message';
  const text = lines.join('\n');
  return {
    subject: `[Contact] ${topic} (${oneLine(message.name, 60)})`,
    text,
    html: htmlOf(text),
  };
}

/**
 * The optional acknowledgement to the sender. Fixed words only: nothing from
 * the form goes into an email to an address the form supplied, or the site
 * would relay whatever a spammer types to whomever they name.
 */
export function acknowledgementEmail() {
  const text = [
    'Hello,',
    '',
    'Thank you for getting in touch. We received your message and will answer as soon as we can.',
    '',
    'If you did not write to us, you can ignore this email.',
  ].join('\n');
  return { subject: 'We received your message', text, html: htmlOf(text) };
}

/** Field errors as Strapi's own validators report them (`details.errors`). */
export function validationErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
  return issues.map((issue) => ({
    path: issue.path.map(String),
    message: issue.message,
    name: 'ValidationError',
  }));
}
