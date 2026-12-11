/**
 * The account's side of personal data (GDPR): its export, its erasure and the
 * re-authentication erasure needs.
 *
 * - `sources()`: the account as a personal data source (the app's privacy
 *   service, src/api/privacy, collects every plugin's): the user, its
 *   sign-in identities, its sessions (devices) and its pending codes.
 * - Re-authentication ("sudo mode"): `DELETE /auth/me` needs a session
 *   confirmed less than `account.reauthMaxAge` seconds ago: a sign-in (magic
 *   link, code, provider, password) or the password typed again
 *   (`POST /auth/me/reauth`). Both are times in the session's metadata
 *   (`loginAt`, set by every sign-in; `reauthAt`), which a refresh carries
 *   over to the rotated session.
 */
import { errors } from '@strapi/utils';

import { AUTH_ERROR_CODES, IDENTITY_UID, USER_UID, VERIFICATION_UID, authError, getConfig, upService } from '../utils';
import { profileOf } from './profile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type User = Record<string, any> & { id: number };

/** users-permissions' sessions (Strapi's session manager, `admin::session` rows with this origin). */
const SESSION_UID = 'admin::session';
const ORIGIN = 'users-permissions';
const APP_PRIVACY = 'api::privacy.privacy';

interface Subject {
  emails: string[];
  phones: string[];
  userId: number | null;
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : (value ?? null));

const metadataOf = (session: { metadata?: unknown } | null): Record<string, unknown> => {
  const raw = session?.metadata;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
};

/** Wrong passwords per user before `POST /auth/me/reauth` answers 429 (this replica). */
const MAX_PASSWORD_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const users = () => strapi.db.query(USER_UID);
  const identities = () => strapi.db.query(IDENTITY_UID);
  const sessions = () => strapi.db.query(SESSION_UID);
  const failures = new Map<number, number[]>();

  const accountSource = {
    name: 'account',
    /** Last: the other sources still find the user (newsletter link, workflow submitter). */
    order: 100,

    /**
     * The addresses and numbers of the account's identities, verified ones
     * only: an identity linked from the account page may carry any email the
     * provider did not vouch for, and must not bring in (or erase) someone
     * else's data.
     */
    async expand(subject: Subject) {
      if (!subject.userId) return {};
      const rows = await identities().findMany({ where: { user: subject.userId, verifiedAt: { $notNull: true } }, select: ['email', 'phone'] });
      return {
        emails: rows.map((row: { email?: string | null }) => row.email).filter(Boolean),
        phones: rows.map((row: { phone?: string | null }) => row.phone).filter(Boolean),
      };
    },

    async export(subject: Subject) {
      if (!subject.userId) return null;
      const user = await users().findOne({ where: { id: subject.userId }, populate: { role: { select: ['type', 'name'] } } });
      if (!user) return null;
      const identityRows = await identities().findMany({ where: { user: subject.userId }, orderBy: { createdAt: 'asc' } });
      const sessionRows = await sessions().findMany({
        where: { userId: String(subject.userId), origin: ORIGIN, status: 'active' },
        orderBy: { createdAt: 'asc' },
      });
      // Listed field by field: the password hash and the reset/confirmation tokens never leave.
      return {
        user: {
          id: user.id,
          documentId: user.documentId,
          username: user.username,
          email: user.email,
          phoneNumber: user.phoneNumber ?? null,
          provider: user.provider,
          confirmed: Boolean(user.confirmed),
          blocked: Boolean(user.blocked),
          role: user.role ? { type: user.role.type, name: user.role.name } : null,
          createdAt: iso(user.createdAt),
          updatedAt: iso(user.updatedAt),
          ...profileOf(user),
        },
        identities: identityRows.map((row: Record<string, unknown>) => ({
          provider: row.provider,
          providerUserId: row.providerUserId,
          email: row.email ?? null,
          phone: row.phone ?? null,
          verifiedAt: iso(row.verifiedAt),
          createdAt: iso(row.createdAt),
        })),
        // Devices signed in, without the session ids tokens are built on.
        sessions: sessionRows.map((row: Record<string, unknown>) => {
          const metadata = metadataOf(row as { metadata?: unknown });
          return {
            deviceName: metadata.deviceName ?? null,
            loginAt: metadata.loginAt ?? null,
            lastActiveAt: iso(row.createdAt),
            expiresAt: iso(row.absoluteExpiresAt ?? row.expiresAt),
          };
        }),
      };
    },

    async erase(subject: Subject) {
      let deleted = 0;
      const identifiers = [...subject.emails, ...subject.phones];
      if (identifiers.length) {
        // Pending magic links and codes (hashed, but still the address or number in clear).
        const { count } = await strapi.db.query(VERIFICATION_UID).deleteMany({ where: { identifier: { $in: identifiers } } });
        deleted += Number(count) || 0;
      }
      if (!subject.userId) return { deleted };
      deleted += Number((await identities().deleteMany({ where: { user: subject.userId } })).count) || 0;
      // Every refresh token of every device: no session outlives the account.
      deleted += Number((await sessions().deleteMany({ where: { userId: String(subject.userId), origin: ORIGIN } })).count) || 0;
      await users().delete({ where: { id: subject.userId } });
      return { deleted: deleted + 1 };
    },
  };

  /** The current session's row (the access token's `sessionId`). */
  async function currentSession(user: User, sessionId: string | undefined) {
    if (!sessionId) return null;
    return sessions().findOne({ where: { sessionId, userId: String(user.id), origin: ORIGIN } });
  }

  const maxAgeMs = () => getConfig().account.reauthMaxAge * 1000;

  /** Whether the session was signed in to, or re-confirmed, recently enough. */
  function isRecent(session: { metadata?: unknown } | null, now = Date.now()) {
    if (!session) return false;
    const metadata = metadataOf(session);
    return [metadata.loginAt, metadata.reauthAt].some((value) => {
      const at = typeof value === 'string' ? Date.parse(value) : NaN;
      return Number.isFinite(at) && at <= now + 60_000 && now - at <= maxAgeMs();
    });
  }

  return {
    sources: () => [accountSource],

    /** What `DELETE /auth/me` will ask of this session. */
    async reauthStatus(user: User, sessionId: string | undefined) {
      const stored = await users().findOne({ where: { id: user.id }, select: ['id', 'password'] });
      return {
        method: stored?.password ? ('password' as const) : ('recentSignIn' as const),
        recentSignIn: isRecent(await currentSession(user, sessionId)),
        maxAgeSeconds: getConfig().account.reauthMaxAge,
      };
    },

    /** `POST /auth/me/reauth`: the password again marks the session as confirmed now. */
    async confirmPassword(user: User, sessionId: string | undefined, password: string) {
      const stored = await users().findOne({ where: { id: user.id }, select: ['id', 'password'] });
      if (!stored?.password) {
        throw new errors.ValidationError('This account has no password: sign in again instead');
      }
      const now = Date.now();
      const recent = (failures.get(user.id) ?? []).filter((at) => now - at < FAILURE_WINDOW_MS);
      if (recent.length >= MAX_PASSWORD_FAILURES) {
        throw authError('rateLimit', AUTH_ERROR_CODES.tooManyAttempts, 'Too many attempts, try again later');
      }
      const valid = await upService('user').validatePassword(password, stored.password);
      if (!valid) {
        failures.set(user.id, [...recent, now]);
        throw authError('validation', AUTH_ERROR_CODES.invalidPassword, 'This password is not correct');
      }
      failures.delete(user.id);
      const session = await currentSession(user, sessionId);
      if (!session) throw new errors.UnauthorizedError('Missing authentication');
      await sessions().update({
        where: { id: session.id },
        data: { metadata: { ...metadataOf(session), reauthAt: new Date(now).toISOString() } },
      });
    },

    /** Throws REAUTH_REQUIRED unless the session is recent enough to delete the account. */
    async assertRecent(user: User, sessionId: string | undefined) {
      if (!isRecent(await currentSession(user, sessionId))) {
        // A PolicyError: Strapi turns a plain ForbiddenError thrown by a handler into a bare 403 without details.
        throw new errors.PolicyError('Confirm it is you first: sign in again or enter your password', {
          code: AUTH_ERROR_CODES.reauthRequired,
        });
      }
    },

    /** The app's privacy service (every source), or the account alone without it. */
    async subjectFor(userId: number): Promise<Subject> {
      const app = strapi.service(APP_PRIVACY);
      if (app) return app.subjectFor({ userId });
      const user = await users().findOne({ where: { id: userId }, select: ['id', 'email', 'phoneNumber', 'confirmed'] });
      // The account's email only once confirmed (see the app's privacy service).
      const subject: Subject = { emails: user?.email && user.confirmed ? [user.email] : [], phones: user?.phoneNumber ? [user.phoneNumber] : [], userId };
      const more = await accountSource.expand(subject);
      return { ...subject, emails: [...new Set([...subject.emails, ...(more.emails ?? [])])], phones: [...new Set([...subject.phones, ...(more.phones ?? [])])] };
    },

    async exportFor(userId: number) {
      const subject = await this.subjectFor(userId);
      const app = strapi.service(APP_PRIVACY);
      if (app) return app.exportFor(subject);
      return {
        format: 'cms-personal-data/1',
        exportedAt: new Date().toISOString(),
        subject: { emails: subject.emails, phones: subject.phones },
        data: { account: await accountSource.export(subject) },
      };
    },

    async deleteAccount(userId: number) {
      const subject = await this.subjectFor(userId);
      const app = strapi.service(APP_PRIVACY);
      const results = app ? await app.eraseFor(subject) : { account: await accountSource.erase(subject) };
      strapi.log.info(`[auth-extras] account ${userId} deleted at the user's request: ${JSON.stringify(results)}`);
      return results;
    },
  };
};
