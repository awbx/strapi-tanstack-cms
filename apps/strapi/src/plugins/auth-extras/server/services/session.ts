/**
 * Issues a users-permissions session the way `POST /auth/local` does
 * (refresh mode): a refresh token per device from the session manager, then a
 * short-lived access token. `/auth/refresh`, `/auth/logout` and
 * `/auth/sessions` work the same for every sign-in method.
 *
 * Unlike `/auth/local`, the refresh token is always in the body: the client's
 * BFF keeps it in its own httpOnly cookie, so users-permissions' cookie mode
 * is not used here.
 */
import { buildSessionMetadata, errors } from '@strapi/utils';

import { AUTH_ERROR_CODES, USER_UID } from '../utils';
import { profileOf } from './profile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const extractDeviceId = (body: unknown) => {
  const { deviceId } = (body ?? {}) as { deviceId?: unknown };
  return typeof deviceId === 'string' && deviceId.length > 0 ? deviceId : undefined;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async sanitizeUser(user: Record<string, any>, ctx: Ctx) {
    return strapi.contentAPI.sanitize.output(user, strapi.getModel(USER_UID), { auth: ctx.state.auth });
  },

  /**
   * The user as the session sees it: sanitized like `/users/me`, plus the
   * role's `type` and `name` only (no permissions, ids or description), plus
   * the user's own profile (private attributes, see the users-permissions
   * extension).
   */
  async sessionUser(id: number, ctx: Ctx) {
    const user = await strapi.db.query(USER_UID).findOne({ where: { id }, populate: { role: { select: ['type', 'name'] } } });
    if (!user) throw new errors.UnauthorizedError('Missing authentication');
    const { role, ...rest } = user;
    const sanitized = await this.sanitizeUser(rest, ctx);
    delete sanitized.role;
    return { ...sanitized, ...profileOf(user), role: role ? { type: role.type, name: role.name } : null };
  },

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async issue(ctx: Ctx, user: Record<string, any>) {
    if (user.blocked) {
      // A PolicyError: Strapi answers a handler's plain ForbiddenError with a bare 403, without the code.
      throw new errors.PolicyError('Your account has been blocked by an administrator', { code: AUTH_ERROR_CODES.blocked });
    }
    const sessions = strapi.sessionManager('users-permissions');
    const metadata = buildSessionMetadata({ userAgent: ctx.request.headers['user-agent'] });
    const refresh = await sessions.generateRefreshToken(String(user.id), extractDeviceId(ctx.request.body), {
      type: 'refresh',
      ...(metadata ? { metadata } : {}),
    });
    const access = await sessions.generateAccessToken(refresh.token);
    if ('error' in access) {
      throw new errors.ApplicationError('Invalid credentials');
    }
    return {
      jwt: access.token,
      refreshToken: refresh.token,
      user: await this.sanitizeUser(user, ctx),
    };
  },
});
