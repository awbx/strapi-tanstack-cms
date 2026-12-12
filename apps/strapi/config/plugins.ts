import path from 'path';

import { AUTH_FEATURES, FORMS_FEATURES, SEARCH_FEATURES, WORKFLOW_EXAMPLE_FEATURES } from '@cms/shared'; // workflow-example: drop WORKFLOW_EXAMPLE_FEATURES

import { authConfig } from '../src/auth';
import { searchPluginConfig } from '../src/search/config';
import { adminSsoUserMapping } from '../src/utils/admin-sso';
import { emailConfig } from '../src/utils/email';
import { sentryConfig } from '../src/utils/sentry';
import { uploadConfig } from '../src/utils/upload';

// Long-form text: articles, events (headings from H2, the page title is the H1).
const body = {
  heading: { levels: [2, 3, 4] },
  bold: true,
  italic: true,
  underline: true,
  strike: true,
  code: true,
  codeBlock: true,
  blockquote: true,
  bulletList: true,
  orderedList: true,
  horizontalRule: true,
  hardBreak: true,
  history: true,
  link: true,
  table: true,
  mediaLibrary: true,
  // Registered in src/admin/app.tsx.
  components: { youtube: true },
};

const tiptapPresets = {
  body,
  // The page's rich-text section can carry the page's H1 (About, Contact).
  page: { ...body, heading: { levels: [1, 2, 3, 4] } },
  // One-line texts (announcements, the hero's small print): emphasis and links.
  inline: { bold: true, italic: true, link: true, hardBreak: true, history: true },
};

/*
 * `strapi build` (package.json's build script sets CMS_ADMIN_BUNDLE_ALL)
 * bundles every switchable plugin's admin pages; the running server loads
 * only the ones switched on, and the admin leaves out the others at boot
 * (src/utils/admin-runtime-config.ts). So one image serves every
 * combination of CMS_FEATURES_* and OIDC_ENABLED.
 */
const bundleAll = process.env.CMS_ADMIN_BUNDLE_ALL === 'true';

export default ({ env }: { env: any }) => {
  // Blank entries in .env (`OIDC_BUTTON_COLOR=`) must mean "unset", not "".
  const optional = (key: string): string | undefined => env(key) || undefined;

  // Both read process.env (S3 bucket and SMTP settings from the platform).
  const upload = uploadConfig(process.env);
  const email = emailConfig(process.env);
  return {
    // Always: the type allow list (src/utils/upload.ts); the bucket with S3 storage.
    upload,
    ...(email && { email }),
    // GraphQL is public (the Public role's find permissions apply to it).
    // The plugin's defaults have no depth limit and no page-size cap: one
    // small nested query with `limit: -1` ties up the server. The site uses
    // REST only.
    graphql: {
      config: {
        depthLimit: env.int('GRAPHQL_DEPTH_LIMIT', 7),
        defaultLimit: 25,
        maxLimit: 100,
        landingPage: false,
        // No stack traces in error answers, whatever NODE_ENV (Apollo adds
        // them outside production).
        apolloServer: { includeStacktraceInErrorResponses: false },
      },
    },
    // Declared before auth-extras, which builds on it (load and bootstrap order).
    'users-permissions': {
      config: {
        // Sessions: short-lived access token + refresh token (/auth/refresh, /auth/logout).
        jwtManagement: 'refresh',
        sessions: { accessTokenLifespan: 15 * 60 },
      },
    },
    // End-user auth extras (magic link, phone OTP, account linking, `can`
    // policy). Off unless FEATURES.auth.enabled (@cms/shared). Integration
    // tests (NODE_ENV=test) configure it in config/env/test/plugins.ts.
    'auth-extras': {
      enabled: AUTH_FEATURES.enabled,
      resolve: path.join(__dirname, '..', 'src', 'plugins', 'auth-extras'),
      ...(process.env.NODE_ENV !== 'test' && { config: authConfig(env) }),
    },
    // workflow-example:begin
    // Example request approval workflow: off unless FEATURES.workflowExample
    // (and auth) is on. Remove it with `pnpm workflow-example:remove`.
    'workflow-example': {
      enabled: bundleAll || WORKFLOW_EXAMPLE_FEATURES.enabled,
      resolve: path.join(__dirname, '..', 'src', 'plugins', 'workflow-example'),
    },
    // workflow-example:end
    // Admin homepage widgets (inbox, content health, overview, events,
    // activity, users, media, system) and their default layout.
    'dashboard-stats': {
      enabled: true,
      resolve: path.join(__dirname, '..', 'src', 'plugins', 'dashboard-stats'),
    },
    // Scheduled publish / unpublish per entry and locale (edit-view panel),
    // run by Strapi cron (server.cron.enabled), once across replicas.
    'publish-schedule': {
      enabled: true,
      resolve: path.join(__dirname, '..', 'src', 'plugins', 'publish-schedule'),
    },
    // Admin audit log (README "Audit log"): who created, changed, published or
    // deleted what, admin sign-ins; read-only page for super admins and roles
    // with "Read the audit log". Daily purge by Strapi cron.
    'audit-log': {
      enabled: true,
      resolve: path.join(__dirname, '..', 'src', 'plugins', 'audit-log'),
      config: {
        retentionDays: env.int('AUDIT_LOG_RETENTION_DAYS', 180),
        enabled: !['1', 'true'].includes(env('SKIP_AUDIT', '')),
      },
    },
    // Form builder (README "Forms", packages/forms/SPEC.md): forms, versions,
    // submissions, private files, notifications, webhooks. On unless
    // FEATURES.forms is off (CMS_FEATURES_FORMS=0): the plugin is not loaded.
    // Settings from the environment (FORMS_*, S3_BUCKET_FORM_FILES).
    forms: {
      enabled: bundleAll || FORMS_FEATURES.enabled,
      resolve: path.join(__dirname, '..', 'src', 'plugins', 'forms'),
    },
    // Site search (README "Search"): the official Meilisearch plugin indexes
    // published pages, articles and events (src/search). Off unless
    // FEATURES.search (@cms/shared, on by default; CMS_FEATURES_SEARCH=0 turns
    // it off): no plugin and no Meilisearch needed then.
    meilisearch: bundleAll || SEARCH_FEATURES.enabled ? { enabled: true, config: searchPluginConfig(env) } : { enabled: false },
    sentry: sentryConfig(process.env),
    // Rich text: the Tiptap editor (custom field plugin::tiptap-editor.RichText),
    // stored as Tiptap JSON. A field picks its preset in schema.json
    // (`options.preset`). The site renders every node these presets allow
    // (apps/client/src/components/content/rich-text-body.tsx); a new feature
    // here needs a renderer there.
    'tiptap-editor': {
      config: { presets: tiptapPresets },
    },
    navigation: {
      enabled: true,
      config: {
        contentTypes: [
          'api::page.page',
          'api::article.article',
          'api::event.event',
        ],
      },
    },
    'oidc-sso': {
      enabled: bundleAll || env.bool('OIDC_ENABLED', false),
      config: {
        issuer: env('OIDC_ISSUER'),
        endpoints: {
          authorization: env('OIDC_AUTHZ_URL'),
          token: env('OIDC_TOKEN_URL'),
          userinfo: env('OIDC_USERINFO_URL'),
          jwks: env('OIDC_JWKS_URL'),
          endSession: env('OIDC_END_SESSION_URL'),
        },
        clientId: env('OIDC_CLIENT_ID'),
        clientSecret: env('OIDC_CLIENT_SECRET'),
        // Defaults to <PUBLIC_URL>/oidc-sso/callback (http://localhost/strapi/... behind the proxy).
        redirectUri: optional('OIDC_REDIRECT_URI') ??
          `${(optional('PUBLIC_URL') ?? 'http://localhost:1337').replace(/\/+$/, '')}/oidc-sso/callback`,
        scopes: env.array('OIDC_SCOPES', ['openid', 'profile', 'email']),

        // Claims (signature-checked) -> admin user fields; throwing refuses the
        // sign-in. Only an email the provider vouches for (email_verified, or
        // Entra's xms_edov), never preferred_username (src/utils/admin-sso.ts).
        userMapping: (claims: Record<string, unknown>) => adminSsoUserMapping(claims, { issuer: env('OIDC_ISSUER') }),

        autoCreateUsers: env.bool('OIDC_AUTO_CREATE', false),
        defaultRoles: env.array('OIDC_DEFAULT_ROLES', []),
        // Email domains allowed to sign in (comma-separated). Empty: any
        // domain the provider vouches for; set it for any multi-tenant or
        // public provider (README "Admin SSO").
        allowedDomains: env.array('OIDC_ALLOWED_DOMAINS', []),
        useUserinfo: env.bool('OIDC_USE_USERINFO', false),
        buttonLabel: env('OIDC_BUTTON_LABEL', 'Login with SSO'),
        // URL, data URI, or inline <svg>...</svg>
        buttonIcon: optional('OIDC_BUTTON_ICON'),
        // CSS color overrides; unset values fall back to Strapi's design tokens
        buttonStyle: {
          background: optional('OIDC_BUTTON_BACKGROUND'),
          color: optional('OIDC_BUTTON_COLOR'),
          borderColor: optional('OIDC_BUTTON_BORDER_COLOR'),
          hoverBackground: optional('OIDC_BUTTON_HOVER_BACKGROUND'),
          hoverColor: optional('OIDC_BUTTON_HOVER_COLOR'),
        },
      },
    },
  };
};
