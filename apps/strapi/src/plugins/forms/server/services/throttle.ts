/**
 * "At most once in a while", the same on every replica: a claim is a row
 * with a unique `throttleKey`; inserting it twice fails in the database
 * (SQLite and Postgres alike), so two requests at once cannot both get it.
 * An expired claim is deleted before trying, and purged daily.
 */
import crypto from 'node:crypto';

import { THROTTLE_UID } from '../../shared/constants';
import { contactSettings, type Strapi } from '../utils';

/** Whether a database error is a unique constraint violation (SQLite, Postgres, MySQL). */
export function isUniqueViolation(error: unknown): boolean {
  const failure = error as { code?: string; message?: string; cause?: unknown } | null;
  if (!failure) return false;
  if (['SQLITE_CONSTRAINT_UNIQUE', '23505', 'ER_DUP_ENTRY'].includes(String(failure.code))) return true;
  if (/unique constraint|UNIQUE constraint failed|duplicate key/i.test(String(failure.message ?? ''))) return true;
  return failure.cause ? isUniqueViolation(failure.cause) : false;
}

export default ({ strapi }: { strapi: Strapi }) => {
  const rows = () => strapi.db.query(THROTTLE_UID);

  return {
    /** A key for `parts` that does not reveal them (an email address becomes a keyed hash). */
    key(kind: string, formId: number, value: string) {
      const hash = crypto.createHmac('sha256', contactSettings().ipSalt).update(`${kind}:${formId}:${value}`).digest('base64url');
      return `${kind}:${formId}:${hash}`;
    },

    /** Claims `key` for `seconds`: true when it was free (or expired), false while someone holds it. */
    async take(key: string, seconds: number, now = new Date()): Promise<boolean> {
      await rows().deleteMany({ where: { throttleKey: key, expiresAt: { $lte: now } } });
      try {
        await rows().create({ data: { throttleKey: key, expiresAt: new Date(now.getTime() + seconds * 1000) } });
        return true;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },

    async purgeExpired(now = new Date()) {
      const { count } = await rows().deleteMany({ where: { expiresAt: { $lte: now } } });
      return count as number;
    },
  };
};
