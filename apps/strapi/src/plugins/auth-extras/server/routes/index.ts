/**
 * Content API routes, under `/api` like users-permissions' `/auth/*`.
 * `request`/`response` are the zod schemas of `@cms/strapi-schemas/auth`, so
 * `strapi openapi generate` documents them for `$api`; the controllers parse
 * bodies with the same objects.
 *
 * `register()` drops the routes of disabled methods, and the dev OTP route
 * outside its env gate. Access goes through users-permissions permissions,
 * granted at bootstrap (send/verify: public and every role; link,
 * identities, me, profile and the account's data: every role but public).
 */
import {
  accountExportSchema,
  accountReauthRequestSchema,
  accountReauthSchema,
  authIdentitiesResponseSchema,
  authMeResponseSchema,
  authResponseSchema,
  authUserResponseSchema,
  magicLinkLinkSchema,
  magicLinkSendSchema,
  magicLinkVerifySchema,
  oidcAuthorizeResponseSchema,
  oidcAuthorizeSchema,
  oidcCallbackResponseSchema,
  oidcCallbackSchema,
  phoneLinkSchema,
  phoneSendOtpSchema,
  phoneVerifySchema,
  profileUpdateSchema,
} from '@cms/strapi-schemas/auth';

export type RouteGroup = 'magicLink' | 'phoneNumber' | 'oidc' | 'identities' | 'profile' | 'account' | 'devOtp';

const json = (schema: unknown) => ({ 'application/json': schema });

/** Strapi's own per-IP limiter (users-permissions `ratelimit` config), on top of the per-identifier limits. */
const rateLimited = { prefix: '', middlewares: ['plugin::users-permissions.rateLimit'] };

export const routes = [
  {
    group: 'magicLink',
    public: true,
    method: 'POST',
    path: '/auth/magic-link/send',
    handler: 'auth.magicLinkSend',
    config: rateLimited,
    request: { body: json(magicLinkSendSchema) },
  },
  {
    group: 'magicLink',
    public: true,
    method: 'POST',
    path: '/auth/magic-link/verify',
    handler: 'auth.magicLinkVerify',
    config: rateLimited,
    request: { body: json(magicLinkVerifySchema) },
    response: authResponseSchema,
  },
  {
    group: 'magicLink',
    public: false,
    method: 'POST',
    path: '/auth/magic-link/link',
    handler: 'auth.magicLinkLink',
    config: rateLimited,
    request: { body: json(magicLinkLinkSchema) },
    response: authUserResponseSchema,
  },
  {
    group: 'phoneNumber',
    public: true,
    method: 'POST',
    path: '/auth/phone/send-otp',
    handler: 'auth.phoneSendOtp',
    config: rateLimited,
    request: { body: json(phoneSendOtpSchema) },
  },
  {
    group: 'phoneNumber',
    public: true,
    method: 'POST',
    path: '/auth/phone/verify',
    handler: 'auth.phoneVerify',
    config: rateLimited,
    request: { body: json(phoneVerifySchema) },
    response: authResponseSchema,
  },
  {
    group: 'phoneNumber',
    public: false,
    method: 'POST',
    path: '/auth/phone/link',
    handler: 'auth.phoneLink',
    config: rateLimited,
    request: { body: json(phoneLinkSchema) },
    response: authUserResponseSchema,
  },
  {
    // The session's user with its role's type and name, without granting
    // users-permissions' `role.find` (which `/users/me?populate=role` needs).
    group: 'identities',
    public: false,
    method: 'GET',
    path: '/auth/me',
    handler: 'auth.me',
    config: { prefix: '' },
    response: authMeResponseSchema,
  },
  {
    group: 'identities',
    public: false,
    method: 'GET',
    path: '/auth/identities',
    handler: 'auth.listIdentities',
    config: { prefix: '' },
    response: authIdentitiesResponseSchema,
  },
  {
    // Removes a provider from the account; never the last way to sign in.
    group: 'identities',
    public: false,
    method: 'DELETE',
    path: '/auth/identities/:documentId',
    handler: 'auth.unlinkIdentity',
    config: rateLimited,
  },
  {
    // OpenID Connect (microsoft, google, oidc), for the client's server: the
    // provider's URL and the sealed transaction it keeps in a cookie. The BFF
    // proxy refuses /auth/oidc/* from browsers.
    group: 'oidc',
    public: true,
    method: 'POST',
    path: '/auth/oidc/:provider/authorize',
    handler: 'auth.oidcAuthorize',
    config: rateLimited,
    request: { body: json(oidcAuthorizeSchema) },
    response: oidcAuthorizeResponseSchema,
  },
  {
    // The provider's answer and the transaction: a session, or the provider
    // linked to the signed-in user (who must be the one that started it).
    group: 'oidc',
    public: true,
    method: 'POST',
    path: '/auth/oidc/:provider/callback',
    handler: 'auth.oidcCallback',
    config: rateLimited,
    request: { body: json(oidcCallbackSchema) },
    response: oidcCallbackResponseSchema,
  },
  {
    // The signed-in user's own profile fields (whitelisted, strict); answers
    // with the session user, like /auth/me.
    group: 'profile',
    public: false,
    method: 'PUT',
    path: '/auth/profile',
    handler: 'auth.updateProfile',
    config: { prefix: '' },
    request: { body: json(profileUpdateSchema) },
    response: authMeResponseSchema,
  },
  {
    // Your data (GDPR access): everything the site holds about the user, as
    // a JSON download. Rate limited per IP; no secrets in it.
    group: 'account',
    public: false,
    method: 'GET',
    path: '/auth/me/export',
    handler: 'auth.exportMe',
    config: rateLimited,
    response: accountExportSchema,
  },
  {
    // What deleting the account will ask: the password, or a recent sign-in.
    group: 'account',
    public: false,
    method: 'GET',
    path: '/auth/me/reauth',
    handler: 'auth.reauthStatus',
    config: { prefix: '' },
    response: accountReauthSchema,
  },
  {
    // The password again: the session counts as just confirmed (sudo mode).
    group: 'account',
    public: false,
    method: 'POST',
    path: '/auth/me/reauth',
    handler: 'auth.reauth',
    config: rateLimited,
    request: { body: json(accountReauthRequestSchema) },
    response: accountReauthSchema,
  },
  {
    // Erasure: needs a session confirmed within `account.reauthMaxAge`;
    // deletes the account and every trace of it (README "Personal data").
    group: 'account',
    public: false,
    method: 'DELETE',
    path: '/auth/me',
    handler: 'auth.deleteMe',
    config: rateLimited,
  },
  {
    // Dev/E2E only: never registered in production (see register()).
    group: 'devOtp',
    public: true,
    method: 'GET',
    path: '/auth/phone/dev/last-otp',
    handler: 'auth.devLastOtp',
    config: { prefix: '', auth: false },
  },
] as const satisfies ReadonlyArray<{
  group: RouteGroup;
  /** Allowed to the users-permissions public role (else signed-in roles only). */
  public: boolean;
  method: string;
  path: string;
  handler: string;
  config?: unknown;
  request?: unknown;
  response?: unknown;
}>;

export default {
  'content-api': {
    type: 'content-api',
    // Filled in register() with the enabled routes (without the group/public markers).
    routes: [] as unknown[],
  },
};
