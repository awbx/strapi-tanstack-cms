/**
 * OAuth on top of users-permissions' grant flow:
 * - `socialProviders` -> the users-permissions grant config (plugin store),
 *   code being the source of truth: providers not configured are disabled;
 * - `GET /auth/:provider/callback` is overridden so the profile goes through
 *   the account-linking rules before the session is issued.
 */
import { errors } from '@strapi/utils';

import type { SocialProviderProfile } from '../../builder';
import { getConfig, getService } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const grantStore = () => strapi.store({ type: 'plugin', name: 'users-permissions', key: 'grant' });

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
        const callbackURL = provider.callbackURL ?? `${config.clientURL?.replace(/\/+$/, '')}/auth/callback/${name}`;
        grant[name] = {
          ...grant[name],
          enabled: true,
          key: provider.clientId,
          secret: provider.clientSecret,
          callback: callbackURL,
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
        },
      });
    },
  };
};
