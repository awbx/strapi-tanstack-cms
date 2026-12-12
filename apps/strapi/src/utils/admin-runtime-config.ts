/**
 * The admin panel's runtime config: what the server decided at boot and the
 * admin must follow, without rebuilding it (one image for every deployment).
 *
 * The admin bundle contains every plugin below (`strapi build` bundles them
 * all, see config/plugins.ts); the server loads only the ones switched on
 * (FEATURES and CMS_FEATURES_* in @cms/shared, OIDC_ENABLED). At boot the
 * admin asks GET /admin/runtime-config which of them the server loaded and
 * leaves the others out (src/admin/runtime/render-admin.ts): no menu entry,
 * settings page or SSO button for a plugin that is off.
 *
 * Pure (no Strapi import): the admin bundle uses it too.
 */

/** The plugins a switch can turn off at run time. */
export const SWITCHABLE_ADMIN_PLUGINS = [
  'forms',
  'meilisearch',
  'oidc-sso',
  'workflow-example', // workflow-example
] as const;
export type SwitchableAdminPlugin = (typeof SWITCHABLE_ADMIN_PLUGINS)[number];

export interface AdminRuntimeConfig {
  /** Every switchable plugin: whether the server loaded it. */
  plugins: Record<string, boolean>;
}

/** The path the admin reads it from (public, under the admin's API). */
export const ADMIN_RUNTIME_CONFIG_PATH = '/admin/runtime-config';

/** The config for a server that loaded `loaded` (plugin names). */
export function adminRuntimeConfig(loaded: Iterable<string>): AdminRuntimeConfig {
  const names = new Set(loaded);
  return { plugins: Object.fromEntries(SWITCHABLE_ADMIN_PLUGINS.map((name) => [name, names.has(name)])) };
}

/**
 * The admin plugins to start: all, minus the switchable ones the server says
 * are off. Without a config (the request failed) nothing is left out: a
 * plugin that is off then shows its pages, which answer errors, rather than
 * an admin without its plugins.
 */
export function enabledAdminPlugins<T>(plugins: Record<string, T>, config: AdminRuntimeConfig | null | undefined): Record<string, T> {
  if (!config?.plugins) return plugins;
  return Object.fromEntries(Object.entries(plugins).filter(([name]) => config.plugins[name] !== false));
}

/** `/admin?x=1` → `admin/?x=1`: relative to the request's own path, so a proxy's prefix stays. */
export function adminSlashLocation(adminPath: string, search: string): string {
  const name = adminPath.split('/').filter(Boolean).pop() ?? 'admin';
  return `${name}/${search}`;
}
