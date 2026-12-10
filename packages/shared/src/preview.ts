/**
 * Strapi's Preview between the admin and the client, signed with the
 * PREVIEW_SECRET both servers share. The secret itself never leaves them: the
 * admin's iframe gets a URL carrying an HMAC of what it grants (which page,
 * draft or published, which locale, until when), and the client checks it
 * before it switches the browser into preview mode.
 *
 * Web Crypto, so the same code runs in Strapi (CommonJS) and the client's
 * server. `crypto.subtle.verify` compares the MACs in constant time.
 */

/** The client's preview entry (a server route). */
export const PREVIEW_ENTRY_PATH = '/api/preview';
/** Leaves preview mode, then back to `?path=`. */
export const PREVIEW_EXIT_PATH = '/api/preview/exit';

/** How long the admin's preview URL and the preview cookie are valid. */
export const PREVIEW_TTL_SECONDS = 60 * 60;

export type PreviewStatus = 'draft' | 'published';

/*
 * What a signature covers. `purpose` keeps an entry URL's signature from
 * being replayed as a cookie and the other way round.
 */
export interface PreviewGrant {
  purpose: 'entry' | 'session';
  /** Local path of the page (entry), '*' for the cookie. */
  path: string;
  status: PreviewStatus;
  locale?: string;
  /** Unix time, seconds. */
  expires: number;
}

const encoder = new TextEncoder();

function message(grant: PreviewGrant) {
  return encoder.encode(['cms-preview-v1', grant.purpose, grant.path, grant.status, grant.locale ?? '', String(grant.expires)].join('\n'));
}

function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

function toBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

export async function signPreviewGrant(secret: string, grant: PreviewGrant): Promise<string> {
  if (!secret) throw new Error('PREVIEW_SECRET is not set');
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), message(grant));
  return toBase64Url(new Uint8Array(mac));
}

/** True when `signature` is the grant's and the grant has not expired. */
export async function verifyPreviewGrant(secret: string, grant: PreviewGrant, signature: string, now = Date.now()): Promise<boolean> {
  if (!secret || !Number.isSafeInteger(grant.expires) || grant.expires * 1000 <= now) return false;
  const mac = fromBase64Url(signature);
  if (!mac) return false;
  return crypto.subtle.verify('HMAC', await hmacKey(secret), mac, message(grant));
}

/**
 * The URL the admin's preview pane opens: the client's entry with a grant
 * for `path`, signed. Strapi's preview handler returns it.
 */
export async function previewEntryUrl(
  clientUrl: string,
  secret: string,
  { path, status, locale }: { path: string; status: PreviewStatus; locale?: string },
  { now = Date.now(), ttlSeconds = PREVIEW_TTL_SECONDS }: { now?: number; ttlSeconds?: number } = {},
): Promise<string> {
  const expires = Math.floor(now / 1000) + ttlSeconds;
  const signature = await signPreviewGrant(secret, { purpose: 'entry', path, status, locale, expires });
  const url = new URL(PREVIEW_ENTRY_PATH, clientUrl);
  url.searchParams.set('path', path);
  url.searchParams.set('status', status);
  if (locale) url.searchParams.set('locale', locale);
  url.searchParams.set('expires', String(expires));
  url.searchParams.set('signature', signature);
  return url.toString();
}
