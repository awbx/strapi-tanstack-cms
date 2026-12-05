import type { AuthExtrasConfig } from '../builder';
import { OWNERSHIP_STATE, type OwnershipState } from './policies/can';
import { routes as allRoutes, type RouteGroup } from './routes';
import { PLUGIN, getConfig, getService } from './utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

/** Fails the boot when an enabled method is missing its secret or config. */
export function assertConfig(config: AuthExtrasConfig, strapi: Strapi) {
  const problems: string[] = [];
  const isProduction = process.env.NODE_ENV === 'production';

  if (strapi.config.get('plugin::users-permissions.jwtManagement') !== 'refresh') {
    problems.push("users-permissions must run with jwtManagement: 'refresh' (config/plugins.ts)");
  }
  if (!config.secret && !strapi.config.get('plugin::users-permissions.jwtSecret') && process.env.NODE_ENV !== 'development') {
    problems.push('JWT_SECRET is not set');
  }

  if (config.magicLink) {
    try {
      const url = new URL(config.magicLink.url);
      if (!/^https?:$/.test(url.protocol)) throw new Error();
    } catch {
      problems.push('magicLink.url must be the absolute URL of the client page (set CLIENT_URL)');
    }
    if (!config.magicLink.sendMagicLink && strapi.config.get('plugin::email.provider', 'sendmail') === 'sendmail') {
      problems.push('magic link sends email: configure the email provider (set SMTP_HOST) or pass sendMagicLink');
    }
  }

  if (config.phoneNumber) {
    if (typeof config.phoneNumber.sendOTP !== 'function') {
      problems.push('phoneNumber needs sendOTP (an SMS gateway)');
    } else if (config.phoneNumber.sendOTP.devOnly && isProduction) {
      problems.push('phoneNumber.sendOTP is the dev console adapter: configure an SMS gateway for production');
    }
  }

  const registry = strapi.plugin('users-permissions').service('providers-registry');
  for (const [name, provider] of Object.entries(config.socialProviders)) {
    const upper = name.toUpperCase();
    if (!provider.clientId) problems.push(`${name}: clientId is not set (${upper}_CLIENT_ID)`);
    if (!provider.clientSecret) problems.push(`${name}: clientSecret is not set (${upper}_CLIENT_SECRET)`);
    const custom = provider.getUserInfo || provider.authorizeURL || provider.tokenURL;
    if (custom && !(provider.getUserInfo && provider.authorizeURL && provider.tokenURL)) {
      problems.push(`${name}: a custom provider needs authorizeURL, tokenURL and getUserInfo`);
    }
    if (!custom && !registry.get(name)) {
      problems.push(`${name}: not a users-permissions provider; give authorizeURL, tokenURL and getUserInfo`);
    }
    if ((!provider.callbackURL || !provider.redirectURL) && !config.clientURL) {
      problems.push(`${name}: set callbackURL and redirectURL, or clientURL (CLIENT_URL)`);
    }
  }

  for (const provider of config.accountLinking.trustedProviders) {
    if (!config.socialProviders[provider]) {
      strapi.log.warn(`[auth-extras] trusted provider "${provider}" is not configured in socialProviders`);
    }
  }

  if (config.accessControl) {
    const { roles, defaultRole } = config.accessControl;
    for (const reserved of ['public', 'authenticated']) {
      if (reserved in roles) problems.push(`accessControl: "${reserved}" is a users-permissions role, pick another name`);
    }
    if (defaultRole && !(defaultRole in roles)) problems.push(`accessControl.defaultRole "${defaultRole}" is not in roles`);
  }

  if (problems.length) {
    throw new Error(`[auth-extras] invalid configuration:\n  - ${problems.join('\n  - ')}`);
  }
}

const enabledGroups = (config: AuthExtrasConfig): Set<RouteGroup> => {
  const groups = new Set<RouteGroup>(['identities']);
  if (config.magicLink) groups.add('magicLink');
  if (config.phoneNumber) {
    groups.add('phoneNumber');
    // Dev/E2E only: the last OTP of the console adapter, never in production.
    if (process.env.NODE_ENV !== 'production' && process.env.AUTH_DEV_OTP === 'true' && config.phoneNumber.sendOTP.lastCode) {
      groups.add('devOtp');
    }
  }
  return groups;
};

/** Routes of the enabled methods, as Strapi route objects. */
export const enabledRoutes = (config: AuthExtrasConfig) => {
  const groups = enabledGroups(config);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return allRoutes.filter((route) => groups.has(route.group)).map(({ group, public: _public, ...route }) => ({ ...route }));
};

/** Actions users-permissions must allow: [public role, every other role]. */
export const routeActions = (config: AuthExtrasConfig) => {
  const groups = enabledGroups(config);
  const active = allRoutes.filter((route) => groups.has(route.group) && route.group !== 'devOtp');
  const action = (handler: string) => `plugin::${PLUGIN}.${handler}`;
  // Signed-in users link OAuth providers through users-permissions' callback.
  const linkOAuth = Object.keys(config.socialProviders).length ? ['plugin::users-permissions.auth.callback'] : [];
  return {
    public: active.filter((route) => route.public).map((route) => action(route.handler)),
    signedIn: [...active.map((route) => action(route.handler)), ...linkOAuth],
  };
};

export default ({ strapi }: { strapi: Strapi }) => {
  const config = getConfig();
  assertConfig(config, strapi);

  // Only the enabled methods' routes exist.
  const plugin = strapi.plugin(PLUGIN);
  plugin.routes['content-api'].routes = enabledRoutes(config);

  // Custom OAuth providers join users-permissions' registry (profile lookup).
  const registry = strapi.plugin('users-permissions').service('providers-registry');
  for (const [name, provider] of Object.entries(config.socialProviders)) {
    if (!provider.getUserInfo) continue;
    registry.add(name, {
      enabled: true,
      icon: 'link',
      grantConfig: {
        key: '',
        secret: '',
        oauth: 2,
        authorize_url: provider.authorizeURL,
        access_url: provider.tokenURL,
        scope: provider.scope ?? [],
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      authCallback: async ({ accessToken, grantResponse }: any) =>
        provider.getUserInfo!({ accessToken, grantResponse: grantResponse ?? {} }),
    });
  }

  // OAuth: the provider returns to the client's relay; the callback links
  // accounts before the session is issued.
  getService('oauth').overrideRedirectUri();
  getService('oauth').overrideCallback();

  if (config.accessControl) {
    // `GET /users/me?populate=role`: users-permissions drops the populate unless
    // the user's role may read roles, so the session never carried its role and
    // the UI's `can` (`<Can>`, authClient.can) always said no. The signed-in
    // user's own role (loaded by the auth strategy) is added here.
    const userController = strapi.plugin('users-permissions').controller('user');
    const me = userController.me.bind(userController);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    userController.me = async (ctx: any) => {
      await me(ctx);
      const role = ctx.state.user?.role;
      if (role && ctx.body && typeof ctx.body === 'object' && !ctx.body.role) {
        const { id, documentId, name, description, type, createdAt, updatedAt } = role;
        ctx.body = { ...ctx.body, role: { id, documentId, name, description: description ?? null, type, createdAt, updatedAt } };
      }
    };
  }

  // Ownership for `:own` grants of the `can` policy: list queries only see the
  // user's documents; `assignOwner` sets the owner on create.
  if (config.accessControl) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    strapi.documents.use(async (context: any, next: () => Promise<unknown>) => {
      const state: OwnershipState | undefined = strapi.requestContext.get()?.state?.[OWNERSHIP_STATE];
      if (!state || state.uid !== context.uid) return next();
      const ownerFilter = { [state.ownerField]: { id: { $eq: state.userId } } };
      if (state.filter && ['findMany', 'findFirst', 'count'].includes(context.action)) {
        const filters = context.params?.filters;
        context.params = { ...context.params, filters: filters ? { $and: [filters, ownerFilter] } : ownerFilter };
      }
      if (state.assignOwner && context.action === 'create') {
        context.params = { ...context.params, data: { ...context.params?.data, [state.ownerField]: state.userId } };
      }
      return next();
    });
  }
};
