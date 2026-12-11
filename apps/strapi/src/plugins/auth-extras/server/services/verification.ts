/**
 * Magic link tokens and phone OTPs: issue, rate-limit, verify, consume.
 * Secrets are stored as HMACs; every row is single-use.
 */
import crypto from 'crypto';

import { AUTH_ERROR_CODES, VERIFICATION_UID, authError, getConfig, hashSecret, safeEqualHex } from '../utils';

export type VerificationType = 'magic_link' | 'phone_otp';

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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const query = () => strapi.db.query(VERIFICATION_UID);

  /** OTP hashes include the identifier: a code is only valid for its own number. */
  const otpHash = (identifier: string, code: string) => hashSecret(`${identifier}:${code}`);

  /** Rejects when the identifier or the IP already asked too often in the window. */
  async function assertSendAllowed(type: VerificationType, identifier: string, ip: string | undefined) {
    const { window, maxPerIdentifier, maxPerIp } = getConfig().rateLimit;
    const since = new Date(Date.now() - window * 1000);
    const byIdentifier = await query().count({ where: { type, identifier, createdAt: { $gt: since } } });
    if (byIdentifier >= maxPerIdentifier) {
      throw authError('rateLimit', AUTH_ERROR_CODES.rateLimited, 'Too many requests, please try again later.');
    }
    if (ip) {
      const byIp = await query().count({ where: { ip, createdAt: { $gt: since } } });
      if (byIp >= maxPerIp) {
        throw authError('rateLimit', AUTH_ERROR_CODES.rateLimited, 'Too many requests, please try again later.');
      }
    }
  }

  /** Stores a new secret for `identifier`. Earlier pending ones stop working. */
  async function store(type: VerificationType, identifier: string, tokenHash: string, ttlSeconds: number, ip?: string, meta?: Record<string, unknown>) {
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

    /** New magic link token (256 bits, base64url). Returns the clear token for the link. */
    async createMagicLinkToken(email: string, ttlSeconds: number, ip?: string, meta?: Record<string, unknown>) {
      const token = crypto.randomBytes(32).toString('base64url');
      await store('magic_link', email, hashSecret(token), ttlSeconds, ip, meta);
      return token;
    },

    /** Consumes a magic link token. Returns the email and meta it was issued for. */
    async consumeMagicLinkToken(token: string): Promise<{ email: string; meta: Record<string, unknown> | null }> {
      const row: VerificationRow | null = await query().findOne({ where: { type: 'magic_link', tokenHash: hashSecret(token) } });
      if (!row || row.consumedAt || isExpired(row) || !(await consume(row))) {
        throw authError('validation', AUTH_ERROR_CODES.invalidToken, 'Invalid or expired link');
      }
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
     * uses one of `allowedAttempts`; then the code is dead.
     */
    async consumeOtp(phoneNumber: string, code: string, allowedAttempts: number) {
      const row: VerificationRow | null = await query().findOne({
        where: { type: 'phone_otp', identifier: phoneNumber, consumedAt: null },
        orderBy: { id: 'desc' },
      });
      if (!row || isExpired(row)) {
        throw authError('validation', AUTH_ERROR_CODES.invalidCode, 'Invalid or expired code');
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
    },
  };
};
