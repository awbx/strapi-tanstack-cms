/**
 * OAuth on top of users-permissions' grant flow:
 * - `socialProviders` -> the users-permissions grant config (plugin store),
 *   code being the source of truth: providers not configured are disabled;
 * - the `redirect_uri` sent to the provider is the client's OAuth relay
 *   (`${clientURL}/api/oauth/<provider>/callback`), not Strapi's own
 *   `/api/connect/<provider>/callback`: the client's server forwards each hop
 *   to Strapi and keeps Strapi's session cookie (state, then the provider's
 *   answer) in a cookie of its own, so the browser never talks to Strapi;
 * - `GET /auth/:provider/callback` is overridden so the profile goes through
 *   the account-linking rules before the session is issued.
 *
 * Also points users-permissions' emails at the client (reset page,
 * confirmation link and where it lands).
 */
import { errors } from '@strapi/utils';

import type { SocialProviderProfile } from '../../builder';
import { getConfig, getService } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const grantStore = () => strapi.store({ type: 'plugin', name: 'users-permissions', key: 'grant' });
  const clientURL = () => getConfig().clientURL?.replace(/\/+$/, '');

  /** Where users-permissions sends the browser after the provider round-trip (the client's return page). */
  const callbackURL = (name: string) =>
    getConfig().socialProviders[name]?.callbackURL ?? `${clientURL()}/auth/callback/${name}`;

  /** The provider's `redirect_uri`: the client's relay to `/api/connect/<provider>/callback`. */
  const redirectURL = (name: string) =>
    getConfig().socialProviders[name]?.redirectURL ?? `${clientURL()}/api/oauth/${name}/callback`;

  async function callback(ctx: Ctx) {
    const provider: string = ctx.params.provider;
    const grant = (await grantStore().get()) ?? {};
    if (!grant[provider]?.enabled) {
      throw new errors.ApplicationError('This provider is disabled');
    }

    // Set by users-permissions' /connect/:provider/callback in the koa session.
    const grantResponse = ctx.session?.grant?.response;
    if (!grantResponse) {
      throw new errors.ApplicationError('OAuth authentication requires a completed provider session');
    }
    // Single use: replaying the callback with the same session does not sign in again.
    ctx.session.grant = {};

    const accessToken = grantResponse.access_token || grantResponse.code || grantResponse.oauth_token;
    if (!accessToken && !grantResponse.id_token) {
      throw new errors.ApplicationError('No access_token.');
    }

    let profile: SocialProviderProfile;
    try {
      profile = await strapi
        .plugin('users-permissions')
        .service('providers-registry')
        .run({ provider, query: grantResponse, accessToken, providers: grant, grantResponse });
    } catch (error) {
      throw new errors.ApplicationError((error as Error).message);
    }

    const user = await getService('accounts').resolveOAuthUser(provider, profile, ctx.state.user);
    ctx.body = await getService('session').issue(ctx, user);
  }

  return {
    callbackURL,
    redirectURL,

    /**
     * users-permissions builds the `redirect_uri` (authorize and token
     * exchange alike) from `server.absoluteUrl`; configured providers get the
     * client's relay instead (the admin panel shows it too). Others keep
     * Strapi's URL.
     */
    overrideRedirectUri() {
      const providers = strapi.plugin('users-permissions').service('providers');
      const original = providers.buildRedirectUri;
      providers.buildRedirectUri = function buildRedirectUri(provider = '') {
        return getConfig().socialProviders[provider] ? redirectURL(provider) : original.call(this, provider);
      };
    },

    /** Wraps users-permissions' `auth.callback`: `local` is untouched, providers link first. */
    overrideCallback() {
      const controller = strapi.plugin('users-permissions').controller('auth');
      const original = controller.callback;
      controller.callback = async function overriddenCallback(ctx: Ctx, next: unknown) {
        const provider = ctx.params?.provider || 'local';
        if (provider === 'local') return original.call(this, ctx, next);
        return callback(ctx);
      };
    },

    /** Writes `socialProviders` into the grant config and the auth settings into `advanced`. */
    async syncSettings() {
      const config = getConfig();
      const store = grantStore();
      const grant = (await store.get()) ?? {};

      for (const name of Object.keys(grant)) {
        if (name === 'email') {
          grant.email = { ...grant.email, enabled: config.emailAndPassword.enabled };
        } else if (!config.socialProviders[name]) {
          grant[name] = { ...grant[name], enabled: false };
        }
      }
      for (const [name, provider] of Object.entries(config.socialProviders)) {
        grant[name] = {
          ...grant[name],
          enabled: true,
          key: provider.clientId,
          secret: provider.clientSecret,
          callback: callbackURL(name),
          ...(provider.scope && { scope: provider.scope }),
          ...(provider.subdomain && { subdomain: provider.subdomain }),
          ...(provider.authorizeURL && { oauth: 2, authorize_url: provider.authorizeURL, access_url: provider.tokenURL }),
        };
      }
      await store.set({ value: grant });

      const advancedStore = strapi.store({ type: 'plugin', name: 'users-permissions', key: 'advanced' });
      const advanced = (await advancedStore.get()) ?? {};
      await advancedStore.set({
        value: {
          ...advanced,
          unique_email: true,
          allow_register: !config.emailAndPassword.disableSignUp,
          email_confirmation: config.emailAndPassword.requireEmailVerification,
          ...(config.accessControl?.defaultRole && { default_role: config.accessControl.defaultRole }),
          // The reset email links to the client's page (`?code=`); a confirmed email lands on sign-in.
          ...(clientURL() && {
            email_reset_password: `${clientURL()}/auth/reset-password`,
            email_confirmation_redirection: `${clientURL()}/auth/sign-in?confirmed=1`,
          }),
        },
      });

      // The confirmation email's link (`<%= URL %>` is Strapi's own
      // /api/auth/email-confirmation) goes through the client's BFF proxy,
      // which relays Strapi's redirect to the sign-in page.
      if (clientURL()) {
        const emailStore = strapi.store({ type: 'plugin', name: 'users-permissions', key: 'email' });
        const email = await emailStore.get();
        const options = email?.email_confirmation?.options;
        if (options?.message) {
          const url = `${clientURL()}/api/strapi/auth/email-confirmation`;
          const message = options.message
            .replace(/<%=\s*URL\s*%>/g, url)
            .replace(/https?:\/\/[^\s"'<>?]*\/api\/strapi\/auth\/email-confirmation/g, url);
          if (message !== options.message) {
            await emailStore.set({
              value: { ...email, email_confirmation: { ...email.email_confirmation, options: { ...options, message } } },
            });
          }
        }
      }
    },
  };
};
