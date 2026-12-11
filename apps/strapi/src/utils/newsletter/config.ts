/**
 * The newsletter's configuration (config/newsletter.ts, read as
 * strapi.config.get('newsletter')). Every value has a default: with nothing
 * set, subscribers live in Strapi only (`NEWSLETTER_PROVIDER=none`), tokens
 * are signed with a key derived from APP_KEYS and emails go from EMAIL_FROM.
 * See README "Newsletter".
 */
import crypto from 'node:crypto';

type Env = Record<string, string | undefined>;

export const NEWSLETTER_PROVIDERS = ['none', 'brevo', 'mailchimp', 'listmonk', 'resend'] as const;
export type NewsletterProviderName = (typeof NEWSLETTER_PROVIDERS)[number];

export interface Limit {
  /** Requests allowed in the window; 0 turns the limit off. */
  max: number;
  /** Window length in seconds. */
  window: number;
}

export interface NewsletterConfig {
  provider: NewsletterProviderName;
  brevo?: { apiKey: string; listId: number; baseUrl: string };
  listmonk?: { url: string; username: string; token: string; listId: number };
  mailchimp?: { apiKey: string; listId: string; baseUrl: string };
  resend?: { apiKey: string; audienceId: string; baseUrl: string };
  /** HMAC key of the confirm and unsubscribe tokens. */
  tokenSecret: string;
  /** How long a confirmation link works. */
  confirmTtlSeconds: number;
  /** Sender of the newsletter's emails (NEWSLETTER_FROM, else Strapi's EMAIL_FROM default). */
  from?: string;
  /** The site, where the emails' links lead (CLIENT_URL). */
  clientUrl: string;
  /** Strapi's own public URL (unused by links, kept for the admin). */
  publicUrl?: string;
  /** A welcome email after the confirmation. */
  sendWelcome: boolean;
  /** Version of the consent wording, stored with each subscription. */
  consentVersion: string;
  /** Shared secret of the provider webhooks; unset: webhooks refused. */
  webhookSecret?: string;
  /** Key of the IP hash (the contact form's: CONTACT_IP_SALT, else APP_KEYS). */
  ipSalt: string;
  rateLimit: {
    /** Sign-ups per IP (database: subscribers requested from that IP hash in the window). */
    ip: Limit;
    /** Every request per IP, this replica's memory. */
    attempts: Limit;
    /** At most one confirmation email per address in this many seconds (silently skipped, same answer). */
    emailCooldown: number;
  };
  minFillMs: number;
  turnstileSecret?: string;
  /** Pending sign-ups older than this are deleted. */
  pendingRetentionDays: number;
  sync: {
    /** Attempts before a sync gives up (syncError keeps the last error). */
    maxAttempts: number;
    /** Backoff base and cap, in seconds. */
    baseDelay: number;
    maxDelay: number;
    /** Records per cron run. */
    batchSize: number;
  };
  /** The every-minute sync and the daily purge (NEWSLETTER_CRON=false: off, e.g. tests). */
  cron: boolean;
}

function nonNegativeInt(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${key} must be a whole number (got "${raw}")`);
  return value;
}

function required(env: Env, key: string, provider: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`NEWSLETTER_PROVIDER=${provider} needs ${key}`);
  return value;
}

function listNumber(env: Env, key: string, provider: string): number {
  const raw = required(env, key, provider);
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${key} must be a list id (a positive whole number, got "${raw}")`);
  return value;
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

export function newsletterConfig(env: Env): NewsletterConfig {
  const provider = (env.NEWSLETTER_PROVIDER?.trim() || 'none') as NewsletterProviderName;
  if (!NEWSLETTER_PROVIDERS.includes(provider)) {
    throw new Error(`NEWSLETTER_PROVIDER must be one of ${NEWSLETTER_PROVIDERS.join(', ')} (got "${provider}")`);
  }
  const appKeys = env.APP_KEYS;
  const tokenSecret =
    env.NEWSLETTER_TOKEN_SECRET?.trim() ||
    (appKeys ? crypto.createHmac('sha256', appKeys).update('newsletter-token').digest('hex') : '');
  if (!tokenSecret) throw new Error('NEWSLETTER_TOKEN_SECRET or APP_KEYS must be set (key of the newsletter links)');
  const ipSalt = env.CONTACT_IP_SALT || appKeys;
  if (!ipSalt) throw new Error('CONTACT_IP_SALT or APP_KEYS must be set (key of the IP hash)');
  const webhookSecret = env.NEWSLETTER_WEBHOOK_SECRET?.trim() || undefined;
  if (webhookSecret && webhookSecret.length < 24) {
    throw new Error('NEWSLETTER_WEBHOOK_SECRET must be at least 24 characters (openssl rand -base64 32)');
  }

  const config: NewsletterConfig = {
    provider,
    tokenSecret,
    confirmTtlSeconds: nonNegativeInt(env, 'NEWSLETTER_CONFIRM_TTL_HOURS', 48) * 3600,
    from: env.NEWSLETTER_FROM?.trim() || env.EMAIL_FROM?.trim() || undefined,
    clientUrl: trimSlash(env.CLIENT_URL?.trim() || 'http://localhost:3000'),
    publicUrl: env.PUBLIC_URL ? trimSlash(env.PUBLIC_URL) : undefined,
    sendWelcome: env.NEWSLETTER_SEND_WELCOME === 'true',
    consentVersion: env.NEWSLETTER_CONSENT_VERSION?.trim() || '1',
    webhookSecret,
    ipSalt,
    rateLimit: {
      ip: {
        max: nonNegativeInt(env, 'NEWSLETTER_RATE_LIMIT_IP_MAX', 5),
        window: nonNegativeInt(env, 'NEWSLETTER_RATE_LIMIT_IP_WINDOW', 600),
      },
      attempts: {
        max: nonNegativeInt(env, 'NEWSLETTER_RATE_LIMIT_ATTEMPTS_MAX', 20),
        window: nonNegativeInt(env, 'NEWSLETTER_RATE_LIMIT_IP_WINDOW', 600),
      },
      emailCooldown: nonNegativeInt(env, 'NEWSLETTER_EMAIL_COOLDOWN_SECONDS', 300),
    },
    minFillMs: nonNegativeInt(env, 'NEWSLETTER_MIN_FILL_SECONDS', 2) * 1000,
    turnstileSecret: env.TURNSTILE_SECRET_KEY || undefined,
    pendingRetentionDays: nonNegativeInt(env, 'NEWSLETTER_PENDING_RETENTION_DAYS', 30),
    sync: {
      maxAttempts: nonNegativeInt(env, 'NEWSLETTER_SYNC_MAX_ATTEMPTS', 8),
      baseDelay: 60,
      maxDelay: 6 * 3600,
      batchSize: 50,
    },
    cron: env.NEWSLETTER_CRON !== 'false',
  };

  if (provider === 'brevo') {
    config.brevo = {
      apiKey: required(env, 'NEWSLETTER_BREVO_API_KEY', provider),
      listId: listNumber(env, 'NEWSLETTER_BREVO_LIST_ID', provider),
      baseUrl: trimSlash(env.NEWSLETTER_BREVO_API_URL || 'https://api.brevo.com/v3'),
    };
  } else if (provider === 'listmonk') {
    config.listmonk = {
      url: trimSlash(required(env, 'NEWSLETTER_LISTMONK_URL', provider)),
      username: required(env, 'NEWSLETTER_LISTMONK_USER', provider),
      token: required(env, 'NEWSLETTER_LISTMONK_TOKEN', provider),
      listId: listNumber(env, 'NEWSLETTER_LISTMONK_LIST_ID', provider),
    };
  } else if (provider === 'mailchimp') {
    const apiKey = required(env, 'NEWSLETTER_MAILCHIMP_API_KEY', provider);
    // The key ends with its data center: `…-us21` -> https://us21.api.mailchimp.com/3.0
    const dc = /-([a-z]+\d+)$/.exec(apiKey)?.[1];
    if (!dc && !env.NEWSLETTER_MAILCHIMP_API_URL) throw new Error('NEWSLETTER_MAILCHIMP_API_KEY must end with its data center (…-us21)');
    config.mailchimp = {
      apiKey,
      listId: required(env, 'NEWSLETTER_MAILCHIMP_LIST_ID', provider),
      baseUrl: trimSlash(env.NEWSLETTER_MAILCHIMP_API_URL || `https://${dc}.api.mailchimp.com/3.0`),
    };
  } else if (provider === 'resend') {
    config.resend = {
      apiKey: required(env, 'NEWSLETTER_RESEND_API_KEY', provider),
      audienceId: required(env, 'NEWSLETTER_RESEND_AUDIENCE_ID', provider),
      baseUrl: trimSlash(env.NEWSLETTER_RESEND_API_URL || 'https://api.resend.com'),
    };
  }
  return config;
}
