/**
 * Strapi's own secrets must be real in production (config/server.ts): the
 * `.env.example` placeholders (`tobemodified`, `change-me`) or short values
 * let anyone forge admin and user tokens. Strapi stops at boot, naming the
 * variables (never their values). Generate each with `openssl rand -base64 32`;
 * APP_KEYS takes several, comma-separated.
 */
type Env = Record<string, string | undefined>;

export const STRAPI_SECRETS = ['APP_KEYS', 'ADMIN_JWT_SECRET', 'JWT_SECRET', 'API_TOKEN_SALT', 'TRANSFER_TOKEN_SALT', 'ENCRYPTION_KEY'] as const;

const PLACEHOLDER = /tobemodified|change-?me|example/i;
const MIN_LENGTH = 32;

const weak = (value: string) => value.trim().length < MIN_LENGTH || PLACEHOLDER.test(value);

/** The secrets that are missing, placeholders or shorter than 32 characters (every APP_KEYS entry counts). */
export function weakSecrets(env: Env): string[] {
  return STRAPI_SECRETS.filter((name) => {
    const value = env[name] ?? '';
    if (name === 'APP_KEYS') {
      const keys = value.split(',').filter((key) => key.trim() !== '');
      return keys.length === 0 || keys.some(weak);
    }
    return weak(value);
  });
}

export function assertProductionSecrets(env: Env): void {
  if (env.NODE_ENV !== 'production') return;
  const names = weakSecrets(env);
  if (names.length) {
    throw new Error(
      `Refusing to start in production with missing, placeholder or short (< ${MIN_LENGTH} characters) secrets: ${names.join(', ')}. ` +
        'Generate each with `openssl rand -base64 32` (APP_KEYS takes several, comma-separated).',
    );
  }
}
