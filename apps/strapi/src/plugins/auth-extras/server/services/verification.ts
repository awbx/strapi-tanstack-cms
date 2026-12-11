/**
 * Magic link tokens and phone OTPs: issue, rate-limit, verify, consume.
 * Secrets are stored as HMACs; every row is single-use.
 */
import crypto from 'crypto';

import { AUTH_ERROR_CODES, VERIFICATION_UID, authError, getConfig, hashSecret, safeEqualHex } from '../utils';

export type VerificationType = 'magic_link' | 'phone_otp' | 'oauth_state';

interface VerificationRow {
  id: number;
  type: VerificationType;
  identifier: string;
  tokenHash: string;
  expiresAt: string | Date;
  attempts: number;
  consumedAt: string | Date | null;
  linkData?: Record<string, unknown> | null;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * What a magic link token is for, stored with it (`linkData`): `signIn`, or
 * `link` (adds the address to `userId`, the signed-in user who asked).
 * Rows from before purposes existed are sign-in links.
 */
export type MagicLinkGrant = { purpose: 'signIn' } | { purpose: 'link'; userId: number };

const grantOf = (data: Record<string, unknown> | null | undefined): MagicLinkGrant =>
  data?.purpose === 'link' && typeof data.userId === 'number' ? { purpose: 'link', userId: data.userId } : { purpose: 'signIn' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const query = () => strapi.db.query(VERIFICATION_UID);

  /** The requester's IP as stored and compared: a keyed hash, never the address. */
  const ipHash = (ip: string | undefined) => (ip ? hashSecret(`ip:${ip}`) : undefined);

  /** OTP hashes include the identifier: a code is only valid for its own number. */
  const otpHash = (identifier: string, code: string) => hashSecret(`${identifier}:${code}`);

  /** Rejects when the identifier or the IP already asked too often in the window. */
  async function assertSendAllowed(type: VerificationType, identifier: string, rawIp: string | undefined) {
    const ip = ipHash(rawIp);
    const { window, maxPerIdentifier, maxPerIp } = getConfig().rateLimit;
    const since = new Date(Date.now() - window * 1000);
    const byIdentifier = await query().count({ where: { type, identifier, createdAt: { $gt: since } } });
    if (byIdentifier >= maxPerIdentifier) {
      throw authError('rateLimit', AUTH_ERROR_CODES.rateLimited, 'Too many requests, please try again later.');
    }
    if (ip) {
      // Emails and texts sent from this IP (OpenID Connect sign-ins have their own limit).
      const byIp = await query().count({ where: { ip, type: { $ne: 'oauth_state' }, createdAt: { $gt: since } } });
      if (byIp >= maxPerIp) {
        throw authError('rateLimit', AUTH_ERROR_CODES.rateLimited, 'Too many requests, please try again later.');
      }
    }
  }

  /** Stores a new secret for `identifier`. Earlier pending ones stop working. */
  async function store(type: VerificationType, identifier: string, tokenHash: string, ttlSeconds: number, rawIp?: string, meta?: Record<string, unknown>) {
    const ip = ipHash(rawIp);
    const now = new Date();
    await query().updateMany({ where: { type, identifier, consumedAt: null }, data: { consumedAt: now } });
    // Housekeeping: rows only matter until they expire and the rate-limit window ends.
    await query().deleteMany({ where: { expiresAt: { $lt: new Date(now.getTime() - DAY) } } });
    await query().create({
      data: {
        type,
        identifier,
        tokenHash,
        expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
        attempts: 0,
        consumedAt: null,
        ip: ip ?? null,
        linkData: meta ?? null,
      },
    });
  }

  /** Marks the row used. False when another request consumed it first. */
  async function consume(row: VerificationRow): Promise<boolean> {
    const { count } = await query().updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } });
    return count === 1;
  }

  const isExpired = (row: VerificationRow) => new Date(row.expiresAt).getTime() <= Date.now();

  return {
    assertSendAllowed,

    /** Records the `state` of an OpenID Connect sign-in (hash only), after the per-IP limit on starting one. */
    async createOAuthState(provider: string, state: string, ttlSeconds: number, rawIp?: string) {
      const ip = ipHash(rawIp);
      const { window, oauthStartsPerIp } = getConfig().rateLimit;
      if (ip) {
        const since = new Date(Date.now() - window * 1000);
        const byIp = await query().count({ where: { type: 'oauth_state', ip, createdAt: { $gt: since } } });
        if (byIp >= oauthStartsPerIp) {
          throw authError('rateLimit', AUTH_ERROR_CODES.rateLimited, 'Too many requests, please try again later.');
        }
      }
      const now = new Date();
      await query().deleteMany({ where: { expiresAt: { $lt: new Date(now.getTime() - DAY) } } });
      // Unlike links and codes, earlier pending states stay valid: one per browser, many browsers.
      await query().create({
        data: {
          type: 'oauth_state',
          identifier: `oidc:${provider}`,
          tokenHash: hashSecret(`oidc:${provider}:${state}`),
          expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
          attempts: 0,
          consumedAt: null,
          ip: ip ?? null,
        },
      });
    },

    /** Uses up the `state` of a sign-in: false when unknown, expired or already used (a replayed answer). */
    async consumeOAuthState(provider: string, state: string): Promise<boolean> {
      const row: VerificationRow | null = await query().findOne({
        where: { type: 'oauth_state', tokenHash: hashSecret(`oidc:${provider}:${state}`) },
      });
      return !!row && !row.consumedAt && !isExpired(row) && (await consume(row));
    },

    /** New magic link token (256 bits, base64url). Returns the clear token for the link. */
    async createMagicLinkToken(email: string, ttlSeconds: number, ip?: string, meta?: Record<string, unknown>) {
      const token = crypto.randomBytes(32).toString('base64url');
      await store('magic_link', email, hashSecret(token), ttlSeconds, ip, meta);
      return token;
    },

    /**
     * Consumes a magic link token issued for `expected`: a sign-in link only
     * signs in, a link token only adds its address to the user who asked for
     * it. A token for anything else is refused without being used up.
     * Returns the email and meta it was issued for.
     */
    async consumeMagicLinkToken(token: string, expected: MagicLinkGrant): Promise<{ email: string; meta: Record<string, unknown> | null }> {
      const row: VerificationRow | null = await query().findOne({ where: { type: 'magic_link', tokenHash: hashSecret(token) } });
      const invalid = () => authError('validation', AUTH_ERROR_CODES.invalidToken, 'Invalid or expired link');
      if (!row || row.consumedAt || isExpired(row)) throw invalid();
      const grant = grantOf(row.linkData);
      const matches =
        grant.purpose === expected.purpose && (grant.purpose === 'signIn' || (expected.purpose === 'link' && grant.userId === expected.userId));
      if (!matches || !(await consume(row))) throw invalid();
      return { email: row.identifier, meta: row.linkData ?? null };
    },

    /** New 6-digit code for a phone number. Returns the clear code to send. */
    async createOtp(phoneNumber: string, ttlSeconds: number, ip?: string) {
      const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
      await store('phone_otp', phoneNumber, otpHash(phoneNumber, code), ttlSeconds, ip);
      return code;
    },

    /**
     * Checks a code against the latest pending one for the number. Every try
     * uses one of `allowedAttempts`; then the code is dead. Over a day, a
     * number gets `rateLimit.maxOtpFailuresPerDay` wrong codes in all (new
     * codes do not reset it): the guessing budget of one number.
     */
    async consumeOtp(phoneNumber: string, code: string, allowedAttempts: number) {
      const row: VerificationRow | null = await query().findOne({
        where: { type: 'phone_otp', identifier: phoneNumber, consumedAt: null },
        orderBy: { id: 'desc' },
      });
      if (!row || isExpired(row)) {
        throw authError('validation', AUTH_ERROR_CODES.invalidCode, 'Invalid or expired code');
      }
      const today: VerificationRow[] = await query().findMany({
        where: { type: 'phone_otp', identifier: phoneNumber, createdAt: { $gt: new Date(Date.now() - DAY) } },
        select: ['id', 'attempts', 'linkData'],
      });
      // Tries that matched are marked `verified` (below); the rest were wrong.
      const failures = today.reduce((sum, entry) => sum + (entry.attempts ?? 0) - (entry.linkData?.verified ? 1 : 0), 0);
      if (failures >= getConfig().rateLimit.maxOtpFailuresPerDay) {
        throw authError('rateLimit', AUTH_ERROR_CODES.tooManyAttempts, 'Too many attempts, try again tomorrow');
      }
      // Take an attempt atomically before comparing: parallel guesses cannot share one.
      const meta = strapi.db.metadata.get(VERIFICATION_UID);
      const column = (name: string) => meta.attributes[name]?.columnName ?? name;
      const taken = await strapi.db
        .getConnection(meta.tableName)
        .where(column('id'), row.id)
        .where(column('attempts'), '<', allowedAttempts)
        .increment(column('attempts'), 1);
      if (!taken) {
        throw authError('rateLimit', AUTH_ERROR_CODES.tooManyAttempts, 'Too many attempts, request a new code');
      }
      if (!safeEqualHex(row.tokenHash, otpHash(phoneNumber, code)) || !(await consume(row))) {
        throw authError('validation', AUTH_ERROR_CODES.invalidCode, 'Invalid or expired code');
      }
      await query().update({ where: { id: row.id }, data: { linkData: { verified: true } } });
    },
  };
};
