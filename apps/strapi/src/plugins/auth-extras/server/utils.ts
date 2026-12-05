import crypto from 'crypto';
import { errors } from '@strapi/utils';
import { AUTH_ERROR_CODES, type AuthErrorCode } from '@cms/strapi-schemas/auth';

import type { AuthExtrasConfig } from '../builder';

export const PLUGIN = 'auth-extras';
export const USER_UID = 'plugin::users-permissions.user';
export const ROLE_UID = 'plugin::users-permissions.role';
export const PERMISSION_UID = 'plugin::users-permissions.permission';
export const VERIFICATION_UID = 'plugin::auth-extras.auth-verification';
export const IDENTITY_UID = 'plugin::auth-extras.auth-identity';

export { AUTH_ERROR_CODES };

export const getConfig = (): AuthExtrasConfig => strapi.config.get(`plugin::${PLUGIN}`) as AuthExtrasConfig;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getService = (name: string): any => strapi.plugin(PLUGIN).service(name);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const upService = (name: string): any => strapi.plugin('users-permissions').service(name);

/** Errors carry `details.code` so the client can branch without parsing messages. */
export const authError = (
  kind: 'validation' | 'application' | 'forbidden' | 'rateLimit' | 'notFound',
  code: AuthErrorCode,
  message: string,
) => {
  const details = { code };
  switch (kind) {
    case 'validation':
      return new errors.ValidationError(message, details);
    case 'forbidden':
      return new errors.ForbiddenError(message, details);
    case 'rateLimit':
      return new errors.RateLimitError(message, details);
    case 'notFound':
      return new errors.NotFoundError(message, details);
    default:
      return new errors.ApplicationError(message, details);
  }
};

/** HMAC of a secret value: a leaked table does not reveal tokens or let anyone brute-force 6-digit codes offline. */
export const hashSecret = (value: string): string => {
  const config = getConfig();
  const key = config.secret || (strapi.config.get('plugin::users-permissions.jwtSecret') as string);
  return crypto.createHmac('sha256', key).update(value).digest('hex');
};

export const safeEqualHex = (a: string, b: string): boolean => {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** zod parse that fails like Strapi's own validators (400 ValidationError with the issues). */
export const parseBody = <T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T; error?: { issues: unknown[] } } }, body: unknown): T => {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new errors.ValidationError('Invalid request body', { errors: result.error?.issues });
  }
  return result.data as T;
};
