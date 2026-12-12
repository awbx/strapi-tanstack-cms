/**
 * The generated .env files: each is its .env.example with fresh secrets and
 * the feature switches. Strapi refuses empty, placeholder or short (< 32
 * characters) secrets in production; these are 32 random bytes, base64url
 * (43 characters, no `+`, `/` or `=` to quote in .env files or URLs).
 */
import { createHmac, randomBytes } from 'node:crypto';

/** 32 random bytes as base64url: 43 characters. */
export function secret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * The Meilisearch keys made from a master key by scripts/meilisearch-keys.sh:
 * a key's value is HMAC-SHA256(master key, key uid) in hex, and the uids are
 * fixed there.
 */
export const MEILISEARCH_KEY_UIDS = {
  MEILISEARCH_ADMIN_KEY: '2f6a1c3e-9b7d-4e21-8c55-0d3e7a9b1c01',
  MEILISEARCH_SEARCH_KEY: '7c4e2a91-3f5b-4d8e-a6c2-5b1d9e0f2a02',
} as const;

export function meilisearchKey(masterKey: string, uid: string): string {
  return createHmac('sha256', masterKey).update(uid).digest('hex');
}

/** One project's secrets, shared by the files that need the same value. */
export interface Secrets {
  DATABASE_PASSWORD: string;
  APP_KEYS: string;
  API_TOKEN_SALT: string;
  ADMIN_JWT_SECRET: string;
  TRANSFER_TOKEN_SALT: string;
  ENCRYPTION_KEY: string;
  JWT_SECRET: string;
  PREVIEW_SECRET: string;
  REVALIDATE_SECRET: string;
  MEILISEARCH_MASTER_KEY: string;
  MEILISEARCH_ADMIN_KEY: string;
  MEILISEARCH_SEARCH_KEY: string;
}

export function generateSecrets(): Secrets {
  const master = secret();
  return {
    DATABASE_PASSWORD: secret(),
    // Strapi signs cookies with several keys (rotation): four, as `strapi new` does.
    APP_KEYS: [secret(), secret(), secret(), secret()].join(','),
    API_TOKEN_SALT: secret(),
    ADMIN_JWT_SECRET: secret(),
    TRANSFER_TOKEN_SALT: secret(),
    ENCRYPTION_KEY: secret(),
    JWT_SECRET: secret(),
    PREVIEW_SECRET: secret(),
    REVALIDATE_SECRET: secret(),
    MEILISEARCH_MASTER_KEY: master,
    MEILISEARCH_ADMIN_KEY: meilisearchKey(master, MEILISEARCH_KEY_UIDS.MEILISEARCH_ADMIN_KEY),
    MEILISEARCH_SEARCH_KEY: meilisearchKey(master, MEILISEARCH_KEY_UIDS.MEILISEARCH_SEARCH_KEY),
  };
}

const STRAPI_SECRETS = ['APP_KEYS', 'API_TOKEN_SALT', 'ADMIN_JWT_SECRET', 'TRANSFER_TOKEN_SALT', 'ENCRYPTION_KEY', 'JWT_SECRET'] as const;

/** The .env files (from their .env.example) and the secrets each one gets. */
export const ENV_FILES = {
  // Docker Compose: every secret; Meilisearch's master key and the keys made from it.
  '.env': [
    'DATABASE_PASSWORD',
    ...STRAPI_SECRETS,
    'PREVIEW_SECRET',
    'REVALIDATE_SECRET',
    'MEILISEARCH_MASTER_KEY',
    'MEILISEARCH_ADMIN_KEY',
    'MEILISEARCH_SEARCH_KEY',
  ],
  // `pnpm dev`: the keys match the master key of the root .env (Meilisearch from docker compose).
  'apps/strapi/.env': [...STRAPI_SECRETS, 'PREVIEW_SECRET', 'REVALIDATE_SECRET', 'MEILISEARCH_ADMIN_KEY'],
  'apps/client/.env': ['PREVIEW_SECRET', 'REVALIDATE_SECRET', 'MEILISEARCH_SEARCH_KEY'],
} as const satisfies Record<string, readonly (keyof Secrets)[]>;

/**
 * Sets `key=value` in a .env text: replaces the value of an active `KEY=`
 * line, else turns the first commented `# KEY=` line into it, else appends
 * it. Comments after a value on the same line go (they described the example).
 */
export function setEnv(text: string, key: string, value: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const active = new RegExp(`^${escaped}=.*$`, 'm');
  if (active.test(text)) return text.replace(active, () => `${key}=${value}`);
  const commented = new RegExp(`^#[ \\t]*${escaped}=.*$`, 'm');
  if (commented.test(text)) return text.replace(commented, () => `${key}=${value}`);
  return `${text}${text.endsWith('\n') || !text ? '' : '\n'}${key}=${value}\n`;
}

/** The value of an active `KEY=` line (unquoted), or undefined. */
export function getEnv(text: string, key: string): string | undefined {
  const match = new RegExp(`^${key}=(.*)$`, 'm').exec(text);
  if (!match) return undefined;
  return match[1]!.trim().replace(/^(["'])(.*)\1$/, '$2');
}

/** A .env text from its example, with these values set. */
export function renderEnv(example: string, values: Record<string, string>): string {
  let text = example;
  for (const [key, value] of Object.entries(values)) text = setEnv(text, key, value);
  return text;
}
