/**
 * Users and identities: who a proof (link, code, OAuth profile) signs in,
 * when a new user is created, and the account-linking rules.
 *
 * - Magic link proves the email: it signs in to the user with that email.
 * - OAuth links to an existing user only for a verified email from a trusted
 *   provider; otherwise "account exists, sign in to link".
 * - A signed-in user can add a verified phone or email to the account.
 *
 * Pre-account takeover: anyone can sign up with a password and someone
 * else's address. When the owner of the address later proves it (magic link,
 * a trusted provider), they get that account, but not what its creator left
 * in it: the password, pending confirmation and reset tokens are cleared and
 * every session of the account is revoked (`takeOver`).
 *
 * Email confirmation off (`emailAndPassword.requireEmailVerification: false`)
 * makes every password account `confirmed` without anyone proving its
 * address, so an existing account's email says nothing about its owner:
 * providers never link by email then (ACCOUNT_EXISTS: sign in, then link),
 * and a magic link takes over a password account whose address no sign-in
 * method has proven yet.
 */
import crypto from 'crypto';

import type { SocialProviderProfile } from '../../builder';
import {
  AUTH_ERROR_CODES,
  IDENTITY_UID,
  ROLE_UID,
  USER_UID,
  authError,
  getConfig,
  normalizeEmail,
} from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type User = Record<string, any> & { id: number };

/**
 * Built-in users-permissions providers whose profile lookup already rejects
 * unverified emails (Strapi 5.59 providers-registry).
 */
const BUILTIN_VERIFIED = new Set([
  'auth0',
  'cas',
  'cognito',
  'discord',
  'github',
  'google',
  'keycloak',
  'linkedin',
  'patreon',
  'twitch',
  'twitter',
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const users = () => strapi.db.query(USER_UID);
  const identities = () => strapi.db.query(IDENTITY_UID);

  async function advancedSettings() {
    return (await strapi.store({ type: 'plugin', name: 'users-permissions', key: 'advanced' }).get()) ?? {};
  }

  async function defaultRoleId(): Promise<number> {
    const settings = await advancedSettings();
    const role = await strapi.db.query(ROLE_UID).findOne({ where: { type: settings.default_role ?? 'authenticated' } });
    if (!role) throw new Error(`auth-extras: default role "${settings.default_role}" not found`);
    return role.id;
  }

  /** A free username from `base` (users-permissions requires a unique one). */
  async function freeUsername(base: string): Promise<string> {
    const clean = base.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'user';
    const candidate = clean.length >= 3 ? clean : `${clean}user`;
    if (!(await users().findOne({ where: { username: candidate } }))) return candidate;
    for (let i = 0; i < 5; i += 1) {
      const next = `${candidate}-${crypto.randomBytes(3).toString('hex')}`;
      if (!(await users().findOne({ where: { username: next } }))) return next;
    }
    return `${candidate}-${crypto.randomUUID()}`;
  }

  async function createUser(data: {
    email: string;
    username: string;
    phoneNumber?: string;
    provider?: string;
    firstName?: string;
    lastName?: string;
  }): Promise<User> {
    return users().create({
      data: {
        username: await freeUsername(data.username),
        email: data.email,
        phoneNumber: data.phoneNumber ?? null,
        provider: data.provider ?? 'local',
        confirmed: true,
        blocked: false,
        role: await defaultRoleId(),
        // Prefilled from the provider; the complete-profile flow still asks for the rest.
        ...(data.firstName && { firstName: data.firstName }),
        ...(data.lastName && { lastName: data.lastName }),
      },
    });
  }

  /** Records that `user` can sign in with `provider` (idempotent). */
  async function ensureIdentity(
    user: User,
    provider: string,
    providerUserId: string,
    extra: { email?: string | null; phone?: string | null; verified?: boolean } = {},
  ) {
    const existing = await identities().findOne({ where: { provider, providerUserId }, populate: { user: { select: ['id'] } } });
    if (existing) {
      if (existing.user?.id !== user.id) {
        throw authError('application', AUTH_ERROR_CODES.alreadyLinked, 'This sign-in method belongs to another account');
      }
      return existing;
    }
    return identities().create({
      data: {
        user: user.id,
        provider,
        providerUserId,
        email: extra.email ?? null,
        phone: extra.phone ?? null,
        verifiedAt: extra.verified === false ? null : new Date(),
      },
    });
  }

  const findByEmail = (email: string): Promise<User | null> => users().findOne({ where: { email: normalizeEmail(email) } });

  /** Password accounts are confirmed without proof of their address (see the top of this file). */
  const unprovenSignUps = () => {
    const { enabled, requireEmailVerification } = getConfig().emailAndPassword;
    return enabled && !requireEmailVerification;
  };

  /** Whether `user`'s address was ever proven: confirmed by email, or by a verified sign-in method for it. */
  async function emailProven(user: User): Promise<boolean> {
    if (!user.confirmed) return false;
    if (!unprovenSignUps() || !user.password) return true;
    const verified = await identities().count({ where: { user: user.id, email: normalizeEmail(user.email), verifiedAt: { $notNull: true } } });
    return verified > 0;
  }

  /**
   * The owner of the address takes the account over: confirmed, without the
   * password and tokens whoever created it chose, and with every session
   * that creator may hold revoked.
   */
  async function takeOver(user: User): Promise<User> {
    const updated = await users().update({
      where: { id: user.id },
      data: { confirmed: true, password: null, confirmationToken: null, resetPasswordToken: null },
    });
    await strapi.sessionManager('users-permissions').invalidateRefreshToken(String(user.id));
    strapi.log.info(`[auth-extras] account ${user.id}: address proven by its owner, password and sessions of its creator removed`);
    return updated;
  }

  /** Email linking (a provider's verified email to an existing account), unless unsafe. */
  const assertEmailLinkable = (provider: string, verified = true) => {
    const { enabled, trustedProviders } = getConfig().accountLinking;
    if (!enabled || !verified || !trustedProviders.includes(provider) || unprovenSignUps()) {
      throw authError(
        'application',
        AUTH_ERROR_CODES.accountExists,
        'An account with this email already exists. Sign in to it, then link this provider.',
      );
    }
  };
  const findByPhone = (phoneNumber: string): Promise<User | null> => users().findOne({ where: { phoneNumber } });

  return {
    findByEmail,
    findByPhone,
    ensureIdentity,

    /** Whether the account has a real (not a phone placeholder) address, confirmed. */
    async hasVerifiedEmail(user: User): Promise<boolean> {
      const stored = await users().findOne({ where: { id: user.id }, select: ['id', 'email', 'confirmed'] });
      return !!stored?.confirmed && !!stored.email && !String(stored.email).toLowerCase().endsWith('.invalid');
    },

    /** Whether a send should go out for this identifier (no enumeration: the route answers 204 either way). */
    async canReceive(kind: 'email' | 'phone', identifier: string, signUpOnVerify: boolean, currentUser?: User | null) {
      const user = kind === 'email' ? await findByEmail(identifier) : await findByPhone(identifier);
      if (user) return !user.blocked;
      return signUpOnVerify || !!currentUser;
    },

    /** Magic link verified: the user with this email, created on first sign-in when allowed. */
    async signInWithEmail(email: string, signUpOnVerify: boolean): Promise<User> {
      let user = await findByEmail(email);
      if (!user) {
        if (!signUpOnVerify) throw authError('application', AUTH_ERROR_CODES.signUpDisabled, 'Sign-up is disabled');
        user = await createUser({ email: normalizeEmail(email), username: email.split('@')[0] });
      } else if (!(await emailProven(user))) {
        // The link proves the address: it confirms a pending password sign-up too, for its owner.
        user = await takeOver(user);
      }
      await ensureIdentity(user, 'magic_link', normalizeEmail(email), { email: normalizeEmail(email) });
      return user;
    },

    /** OTP verified: the user with this number, created on first sign-in when allowed. */
    async signInWithPhone(phoneNumber: string, signUpOnVerify: boolean): Promise<User> {
      let user = await findByPhone(phoneNumber);
      if (!user) {
        if (!signUpOnVerify) throw authError('application', AUTH_ERROR_CODES.signUpDisabled, 'Sign-up is disabled');
        const phone = getConfig().phoneNumber;
        const digits = phoneNumber.replace(/\D/g, '');
        const email = phone?.getTempEmail?.(phoneNumber) ?? `${digits}@phone.invalid`;
        if (await findByEmail(email)) throw authError('application', AUTH_ERROR_CODES.accountExists, 'An account already exists');
        user = await createUser({ email, username: `user${digits}`, phoneNumber });
      }
      await ensureIdentity(user, 'phone', phoneNumber, { phone: phoneNumber });
      return user;
    },

    /** Adds a verified phone number to the signed-in user. */
    async addPhone(user: User, phoneNumber: string): Promise<User> {
      const owner = await findByPhone(phoneNumber);
      if (owner && owner.id !== user.id) {
        throw authError('application', AUTH_ERROR_CODES.alreadyLinked, 'This phone number belongs to another account');
      }
      const updated = await users().update({ where: { id: user.id }, data: { phoneNumber } });
      await ensureIdentity(updated, 'phone', phoneNumber, { phone: phoneNumber });
      return updated;
    },

    /** Sets a verified email on the signed-in user (replaces a phone placeholder or an old address). */
    async addEmail(user: User, email: string): Promise<User> {
      const normalized = normalizeEmail(email);
      const owner = await findByEmail(normalized);
      if (owner && owner.id !== user.id) {
        throw authError('application', AUTH_ERROR_CODES.alreadyLinked, 'This email belongs to another account');
      }
      const updated = await users().update({ where: { id: user.id }, data: { email: normalized, confirmed: true } });
      await ensureIdentity(updated, 'magic_link', normalized, { email: normalized });
      return updated;
    },

    /**
     * OAuth profile -> user, before any session is issued:
     * 1. a known identity signs in to its user;
     * 2. a signed-in user links the provider to the account;
     * 3. an existing user with the same email is linked only for a verified
     *    email from a trusted provider, else "account exists, sign in to link";
     * 4. otherwise a new user, when registration is allowed.
     */
    async resolveOAuthUser(provider: string, profile: SocialProviderProfile, currentUser?: User | null): Promise<User> {
      const email = profile.email ? normalizeEmail(profile.email) : '';
      if (!email) throw authError('application', AUTH_ERROR_CODES.invalidToken, 'Email was not available');
      const providerUserId = String(profile.id ?? email);
      const verified = profile.emailVerified ?? BUILTIN_VERIFIED.has(provider);

      const identity = await identities().findOne({ where: { provider, providerUserId }, populate: ['user'] });
      if (identity?.user) {
        if (currentUser && currentUser.id !== identity.user.id) {
          throw authError('application', AUTH_ERROR_CODES.alreadyLinked, 'This account is linked to another user');
        }
        return identity.user;
      }

      if (currentUser) {
        await ensureIdentity(currentUser, provider, providerUserId, { email, verified });
        return currentUser;
      }

      const existing = await findByEmail(email);
      if (existing) {
        assertEmailLinkable(provider, verified);
        const user = existing.confirmed ? existing : await takeOver(existing);
        await ensureIdentity(user, provider, providerUserId, { email, verified });
        return user;
      }

      const settings = await advancedSettings();
      if (!settings.allow_register) {
        throw authError('application', AUTH_ERROR_CODES.signUpDisabled, 'Register action is actually not available.');
      }
      const user = await createUser({ email, username: profile.username || email.split('@')[0], provider });
      await ensureIdentity(user, provider, providerUserId, { email, verified });
      return user;
    },

    /**
     * OpenID Connect profile (ID token verified) -> user, before any session
     * is issued. Stricter than the grant providers above, as the email is the
     * key to existing accounts:
     * 1. a known identity (provider + its user id) signs in to its user;
     * 2. `link`: the signed-in user gets the identity (any email, verified or not);
     * 3. no email the provider vouches for (`emailVerified`, ../oidc/registry):
     *    EMAIL_NOT_VERIFIED, nothing is created or linked;
     * 4. an account with that email: linked when account linking trusts the
     *    provider and email confirmation is on (else ACCOUNT_EXISTS: sign in,
     *    then link). An unconfirmed password sign-up is taken over first:
     *    whoever chose its password never proved the address (pre-account
     *    takeover);
     * 5. else a new account, when sign-up is open (`created`: the client goes
     *    on to complete the profile).
     */
    async resolveOidcUser(
      provider: string,
      profile: { id: string; email: string | null; emailVerified: boolean; firstName?: string; lastName?: string; username?: string },
      linkTo?: User | null,
    ): Promise<{ user: User; created: boolean }> {
      const email = profile.email ? normalizeEmail(profile.email) : null;
      const identity = await identities().findOne({ where: { provider, providerUserId: profile.id }, populate: ['user'] });
      if (identity?.user) {
        if (linkTo && linkTo.id !== identity.user.id) {
          throw authError('application', AUTH_ERROR_CODES.alreadyLinked, 'This account is linked to another user');
        }
        return { user: identity.user, created: false };
      }
      if (identity) await identities().delete({ where: { id: identity.id } }); // orphan (user deleted elsewhere)

      if (linkTo) {
        await ensureIdentity(linkTo, provider, profile.id, { email, verified: profile.emailVerified });
        return { user: linkTo, created: false };
      }

      if (!email || !profile.emailVerified) {
        throw authError(
          'application',
          AUTH_ERROR_CODES.emailNotVerified,
          'Your account at this provider has no verified email address. Sign in another way, then link it from your account page.',
        );
      }

      const existing = await findByEmail(email);
      if (existing) {
        assertEmailLinkable(provider);
        const user = existing.confirmed ? existing : await takeOver(existing);
        await ensureIdentity(user, provider, profile.id, { email, verified: true });
        return { user, created: false };
      }

      const settings = await advancedSettings();
      if (!settings.allow_register) {
        throw authError('application', AUTH_ERROR_CODES.signUpDisabled, 'Register action is actually not available.');
      }
      const user = await createUser({
        email,
        username: profile.username || email.split('@')[0],
        provider,
        firstName: profile.firstName,
        lastName: profile.lastName,
      });
      await ensureIdentity(user, provider, profile.id, { email, verified: true });
      return { user, created: true };
    },

    /**
     * Removes an OAuth identity of `user`, unless it is the last way in: a
     * password (with password sign-in on), an email link (magic link on, a
     * real address), a text code (phone OTP on, a number), or another
     * identity of a configured provider must remain.
     */
    async unlinkIdentity(user: User, documentId: string) {
      const config = getConfig();
      const rows: Array<Record<string, unknown> & { id: number; provider: string; documentId: string }> = await identities().findMany({
        where: { user: user.id },
      });
      const target = rows.find((row) => row.documentId === documentId);
      if (!target) throw authError('notFound', AUTH_ERROR_CODES.invalidToken, 'No such sign-in method on this account');
      if (['local', 'magic_link', 'phone'].includes(target.provider)) {
        throw authError('validation', AUTH_ERROR_CODES.lastSignInMethod, 'Only providers can be unlinked');
      }
      const stored = await users().findOne({ where: { id: user.id }, select: ['id', 'password', 'email', 'phoneNumber'] });
      const configured = (provider: string) => !!(config.oidcProviders[provider] || config.socialProviders[provider]);
      const remaining = [
        config.emailAndPassword.enabled && !!stored?.password,
        !!config.magicLink && !!stored?.email && !String(stored.email).endsWith('.invalid'),
        !!config.phoneNumber && !!stored?.phoneNumber,
        rows.some((row) => row.id !== target.id && configured(row.provider)),
      ].some(Boolean);
      if (!remaining) {
        throw authError(
          'validation',
          AUTH_ERROR_CODES.lastSignInMethod,
          'This is the only way to sign in to this account. Add another one before removing it.',
        );
      }
      await identities().delete({ where: { id: target.id } });
    },

    async listIdentities(user: User) {
      const rows = await identities().findMany({ where: { user: user.id }, orderBy: { createdAt: 'asc' } });
      return rows.map((row: Record<string, unknown>) => ({
        documentId: row.documentId,
        provider: row.provider,
        email: row.email ?? null,
        phone: row.phone ?? null,
        verifiedAt: row.verifiedAt ? new Date(row.verifiedAt as string).toISOString() : null,
        createdAt: new Date(row.createdAt as string).toISOString(),
      }));
    },
  };
};
