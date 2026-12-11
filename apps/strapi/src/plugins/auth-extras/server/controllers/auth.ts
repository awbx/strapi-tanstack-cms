import {
  accountReauthRequestSchema,
  magicLinkLinkSchema,
  magicLinkSendSchema,
  magicLinkVerifySchema,
  oidcAuthorizeSchema,
  oidcCallbackSchema,
  phoneLinkSchema,
  phoneSendOtpSchema,
  phoneVerifySchema,
  profileUpdateSchema,
  type AccountReauthRequest,
  type MagicLinkLink,
  type MagicLinkSend,
  type MagicLinkVerify,
  type OidcAuthorize,
  type OidcCallback,
  type PhoneLink,
  type PhoneSendOtp,
  type PhoneVerify,
  type ProfileUpdate,
} from '@cms/strapi-schemas/auth';
import { errors } from '@strapi/utils';

import type { SendMagicLink } from '../../builder';
import { getConfig, getService, normalizeEmail, parseBody } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Default delivery: Strapi's email plugin (nodemailer from SMTP env). */
export const sendMagicLinkEmail: SendMagicLink = async ({ email, url }, { strapi }) => {
  const subject = getConfig().magicLink?.subject ?? 'Your sign-in link';
  const minutes = Math.round((getConfig().magicLink?.expiresIn ?? 900) / 60);
  await strapi
    .plugin('email')
    .service('email')
    .send({
      to: email,
      subject,
      text: `Sign in with this link (valid ${minutes} minutes, once):\n\n${url}\n\nIf you did not ask for it, ignore this email.`,
      html: `<p>Sign in with this link (valid ${minutes} minutes, once):</p><p><a href="${escapeHtml(url)}">Sign in</a></p><p>If you did not ask for it, ignore this email.</p>`,
    });
};

const noContent = (ctx: Ctx) => {
  ctx.status = 204;
  ctx.body = null;
};

const requireUser = (ctx: Ctx) => {
  if (!ctx.state.user) throw new errors.UnauthorizedError('Missing authentication');
  return ctx.state.user;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const verification = () => getService('verification');
  const accounts = () => getService('accounts');
  const session = () => getService('session');

  const magicLinkConfig = () => {
    const config = getConfig().magicLink;
    if (!config) throw new errors.NotFoundError();
    return config;
  };
  const phoneConfig = () => {
    const config = getConfig().phoneNumber;
    if (!config) throw new errors.NotFoundError();
    return config;
  };

  return {
    /**
     * POST /auth/magic-link/send -> 204. Same answer whether or not the email
     * has an account. `purpose: 'link'` (signed in): a link that adds the
     * address to this account only (the token carries the user's id); an
     * account with a verified address must have signed in recently to
     * replace it (REAUTH_REQUIRED).
     */
    async magicLinkSend(ctx: Ctx) {
      const config = magicLinkConfig();
      const body = parseBody<MagicLinkSend>(magicLinkSendSchema, ctx.request.body);
      const email = normalizeEmail(body.email);
      const linking = body.purpose === 'link';
      const current = linking ? requireUser(ctx) : null;
      if (current && (await accounts().hasVerifiedEmail(current))) {
        await getService('privacy').assertRecent(current, ctx.state.session?.id);
      }
      await verification().assertSendAllowed('magic_link', email, ctx.request.ip);

      if (await accounts().canReceive('email', email, config.signUpOnVerify, ctx.state.user)) {
        const meta = {
          ...(current ? { purpose: 'link', userId: current.id } : { purpose: 'signIn' }),
          ...(body.callbackURL && { callbackURL: body.callbackURL }),
        };
        const token = await verification().createMagicLinkToken(email, config.expiresIn, ctx.request.ip, meta);
        const url = new URL(config.url);
        url.searchParams.set('token', token);
        if (body.callbackURL) url.searchParams.set('callbackURL', body.callbackURL);
        // The landing page asks "Add <email> to your account?" before linking.
        if (current) url.searchParams.set('email', email);
        await (config.sendMagicLink ?? sendMagicLinkEmail)({ email, url: url.toString(), token }, { strapi });
      }
      noContent(ctx);
    },

    /** POST /auth/magic-link/verify -> { jwt, refreshToken, user }. Sign-in links only. */
    async magicLinkVerify(ctx: Ctx) {
      const config = magicLinkConfig();
      const body = parseBody<MagicLinkVerify>(magicLinkVerifySchema, ctx.request.body);
      const { email } = await verification().consumeMagicLinkToken(body.token, { purpose: 'signIn' });
      const user = await accounts().signInWithEmail(email, config.signUpOnVerify);
      ctx.body = await session().issue(ctx, user);
    },

    /**
     * POST /auth/magic-link/link (signed in) -> { user }: sets the link's
     * email on the account. Only a link this same user asked for
     * (`purpose: 'link'`): a sign-in link or another account's is refused, so
     * a crafted link cannot put someone else's address on the account.
     */
    async magicLinkLink(ctx: Ctx) {
      magicLinkConfig();
      const current = requireUser(ctx);
      const body = parseBody<MagicLinkLink>(magicLinkLinkSchema, ctx.request.body);
      const { email } = await verification().consumeMagicLinkToken(body.token, { purpose: 'link', userId: current.id });
      const user = await accounts().addEmail(current, email);
      ctx.body = { user: await session().sanitizeUser(user, ctx) };
    },

    /** POST /auth/phone/send-otp -> 204 */
    async phoneSendOtp(ctx: Ctx) {
      const config = phoneConfig();
      const { phoneNumber } = parseBody<PhoneSendOtp>(phoneSendOtpSchema, ctx.request.body);
      await verification().assertSendAllowed('phone_otp', phoneNumber, ctx.request.ip);

      if (await accounts().canReceive('phone', phoneNumber, config.signUpOnVerify, ctx.state.user)) {
        const code = await verification().createOtp(phoneNumber, config.expiresIn, ctx.request.ip);
        await config.sendOTP({ phoneNumber, code }, { strapi });
      }
      noContent(ctx);
    },

    /** POST /auth/phone/verify -> { jwt, refreshToken, user } */
    async phoneVerify(ctx: Ctx) {
      const config = phoneConfig();
      const { phoneNumber, code } = parseBody<PhoneVerify>(phoneVerifySchema, ctx.request.body);
      await verification().consumeOtp(phoneNumber, code, config.allowedAttempts);
      const user = await accounts().signInWithPhone(phoneNumber, config.signUpOnVerify);
      ctx.body = await session().issue(ctx, user);
    },

    /** POST /auth/phone/link (signed in) -> { user }: adds the verified number to the account. */
    async phoneLink(ctx: Ctx) {
      const config = phoneConfig();
      const current = requireUser(ctx);
      const { phoneNumber, code } = parseBody<PhoneLink>(phoneLinkSchema, ctx.request.body);
      await verification().consumeOtp(phoneNumber, code, config.allowedAttempts);
      const user = await accounts().addPhone(current, phoneNumber);
      ctx.body = { user: await session().sanitizeUser(user, ctx) };
    },

    /** GET /auth/me (signed in) -> { user } with `role: { type, name } | null` */
    async me(ctx: Ctx) {
      const current = requireUser(ctx);
      ctx.body = { user: await session().sessionUser(current.id, ctx) };
    },

    /**
     * PUT /auth/profile (signed in) -> { user } like /auth/me. Only the
     * caller's own profile fields: the body is parsed strictly, so role,
     * email, confirmed, blocked, provider or an id are a 400.
     */
    async updateProfile(ctx: Ctx) {
      const current = requireUser(ctx);
      const body = parseBody<ProfileUpdate>(profileUpdateSchema, ctx.request.body);
      await getService('profile').update(current.id, body);
      ctx.body = { user: await session().sessionUser(current.id, ctx) };
    },

    /** GET /auth/identities (signed in) -> { data: identities } */
    async listIdentities(ctx: Ctx) {
      const current = requireUser(ctx);
      ctx.body = { data: await accounts().listIdentities(current) };
    },

    /** DELETE /auth/identities/:documentId (signed in) -> 204; LAST_SIGN_IN_METHOD when it is the only way in. */
    async unlinkIdentity(ctx: Ctx) {
      const current = requireUser(ctx);
      await accounts().unlinkIdentity(current, String(ctx.params.documentId ?? ''));
      noContent(ctx);
    },

    /**
     * POST /auth/oidc/:provider/authorize -> { url, transaction }. For the
     * client's server (the browser never sees the transaction): `link` needs
     * the signed-in user, whose id is sealed into the transaction.
     */
    async oidcAuthorize(ctx: Ctx) {
      const { intent } = parseBody<OidcAuthorize>(oidcAuthorizeSchema, ctx.request.body);
      if (intent === 'link') requireUser(ctx);
      ctx.body = await getService('oidc').authorize(String(ctx.params.provider), {
        intent,
        userId: ctx.state.user?.id ?? null,
        ip: ctx.request.ip,
      });
    },

    /**
     * POST /auth/oidc/:provider/callback -> { intent, user, created, jwt?, refreshToken? }:
     * a session for `signIn`, the provider added to the signed-in user for `link`.
     */
    async oidcCallback(ctx: Ctx) {
      const provider = String(ctx.params.provider);
      const body = parseBody<OidcCallback>(oidcCallbackSchema, ctx.request.body);
      const current = ctx.state.user ?? null;
      const result = await getService('oidc').callback(provider, { ...body, userId: current?.id ?? null });
      if (result.intent === 'link') {
        const { user } = await accounts().resolveOidcUser(provider, result.profile, current);
        ctx.body = { intent: 'link', user: await session().sanitizeUser(user, ctx), created: false };
        return;
      }
      const { user, created } = await accounts().resolveOidcUser(provider, result.profile, null);
      ctx.body = { intent: 'signIn', created, ...(await session().issue(ctx, user)) };
    },

    /** GET /auth/me/export (signed in) -> the personal data document, as a download. */
    async exportMe(ctx: Ctx) {
      const current = requireUser(ctx);
      const document = await getService('privacy').exportFor(current.id);
      const day = new Date().toISOString().slice(0, 10);
      ctx.set('Content-Disposition', `attachment; filename="my-data-${day}.json"`);
      ctx.set('Cache-Control', 'private, no-store');
      ctx.body = document;
    },

    /** GET /auth/me/reauth (signed in) -> { method, recentSignIn, maxAgeSeconds } */
    async reauthStatus(ctx: Ctx) {
      const current = requireUser(ctx);
      ctx.body = await getService('privacy').reauthStatus(current, ctx.state.session?.id);
    },

    /** POST /auth/me/reauth (signed in, with a password) -> the status, now recent. */
    async reauth(ctx: Ctx) {
      const current = requireUser(ctx);
      const { password } = parseBody<AccountReauthRequest>(accountReauthRequestSchema, ctx.request.body);
      await getService('privacy').confirmPassword(current, ctx.state.session?.id, password);
      ctx.body = await getService('privacy').reauthStatus(current, ctx.state.session?.id);
    },

    /**
     * DELETE /auth/me (signed in, session confirmed recently) -> 204. The
     * account, its identities and sessions, its newsletter subscription,
     * contact and lead messages; workflow requests are anonymized.
     */
    async deleteMe(ctx: Ctx) {
      const current = requireUser(ctx);
      await getService('privacy').assertRecent(current, ctx.state.session?.id);
      await getService('privacy').deleteAccount(current.id);
      noContent(ctx);
    },

    /** GET /auth/phone/dev/last-otp?phoneNumber= (dev only, AUTH_DEV_OTP=true) -> { code } */
    async devLastOtp(ctx: Ctx) {
      const lastCode = getConfig().phoneNumber?.sendOTP.lastCode;
      const phoneNumber = String(ctx.query.phoneNumber ?? '');
      const code = lastCode?.(phoneNumber);
      if (!code) throw new errors.NotFoundError('No code sent to this number');
      ctx.body = { code };
    },
  };
};
