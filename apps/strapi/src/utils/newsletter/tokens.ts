/**
 * The newsletter's signed links (HMAC-SHA256, base64url). Nothing is stored:
 * the subscriber's document id and the signature are the whole token.
 *
 * - Confirm: `c.<documentId>.<expires>.<sig>`. Expires after
 *   `confirmTtlSeconds` (48 h). `expires` (ms) is the sign-up time plus the TTL,
 *   and the service only accepts the token of the latest sign-up
 *   (`requestedAt`), so a new sign-up retires older links.
 * - Unsubscribe: `u.<documentId>.<sig>`. Never expires (old newsletters keep
 *   working links); dies with the subscriber.
 *
 * Self-contained (node:crypto only) so it is unit-tested directly.
 */
import crypto from 'node:crypto';

export type TokenError = 'invalid' | 'expired';

export type TokenResult<T> = { ok: true; value: T } | { ok: false; reason: TokenError };

const sign = (secret: string, payload: string) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** When (ms since the epoch) the link of a sign-up made at `requestedAt` stops working: unique per sign-up. */
export const confirmExpiry = (requestedAt: Date | string, ttlSeconds: number) =>
  new Date(requestedAt).getTime() + ttlSeconds * 1000;

export function confirmToken(secret: string, documentId: string, expires: number) {
  const payload = `c.${documentId}.${expires}`;
  return `${payload}.${sign(secret, payload)}`;
}

export function verifyConfirmToken(
  secret: string,
  token: string,
  now = Date.now(),
): TokenResult<{ documentId: string; expires: number }> {
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'c' || !ID.test(parts[1]) || !/^\d{1,15}$/.test(parts[2])) return { ok: false, reason: 'invalid' };
  const [kind, documentId, expires, signature] = parts;
  if (!safeEqual(signature, sign(secret, `${kind}.${documentId}.${expires}`))) return { ok: false, reason: 'invalid' };
  if (Number(expires) < now) return { ok: false, reason: 'expired' };
  return { ok: true, value: { documentId, expires: Number(expires) } };
}

export function unsubscribeToken(secret: string, documentId: string) {
  const payload = `u.${documentId}`;
  return `${payload}.${sign(secret, payload)}`;
}

export function verifyUnsubscribeToken(secret: string, token: string): TokenResult<{ documentId: string }> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'u' || !ID.test(parts[1])) return { ok: false, reason: 'invalid' };
  const [kind, documentId, signature] = parts;
  if (!safeEqual(signature, sign(secret, `${kind}.${documentId}`))) return { ok: false, reason: 'invalid' };
  return { ok: true, value: { documentId } };
}

/** Constant-time comparison of a webhook's secret with the configured one. */
export function sameSecret(given: string | undefined | null, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}
