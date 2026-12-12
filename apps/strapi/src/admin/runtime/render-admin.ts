/**
 * Starts the admin panel with only the plugins this server loaded. Strapi's
 * generated entry (.strapi/client/app.js) calls `renderAdmin` from here
 * instead of from @strapi/strapi/admin (the import is swapped by
 * ../vite.config.ts): the switchable plugins (forms, search, SSO, ...) are
 * all in the bundle, and the server says at run time which are on
 * (GET /admin/runtime-config, src/utils/admin-runtime-config.ts).
 */
import { renderAdmin as strapiRenderAdmin } from '@strapi/strapi/admin';

import {
  ADMIN_RUNTIME_CONFIG_PATH,
  enabledAdminPlugins,
  type AdminRuntimeConfig,
} from '../../utils/admin-runtime-config';

type Options = Parameters<typeof strapiRenderAdmin>[1];

/** Strapi's URL as the admin reaches it: the prefix the page was loaded under (../vite.config.ts), else the origin. */
function backendUrl(): string {
  const url = process.env.STRAPI_ADMIN_BACKEND_URL ?? '';
  if (/^https?:\/\//.test(url)) return url.replace(/\/+$/, '');
  return `${window.location.origin}${url}`.replace(/\/+$/, '');
}

async function loadRuntimeConfig(): Promise<AdminRuntimeConfig | null> {
  try {
    const response = await fetch(`${backendUrl()}${ADMIN_RUNTIME_CONFIG_PATH}`, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    });
    if (!response.ok) throw new Error(`${ADMIN_RUNTIME_CONFIG_PATH} answered ${response.status}`);
    return (await response.json()) as AdminRuntimeConfig;
  } catch (error) {
    console.error('[admin] runtime config unavailable, every plugin starts:', error);
    return null;
  }
}

export async function renderAdmin(element: HTMLElement | null, options: Options) {
  const config = await loadRuntimeConfig();
  return strapiRenderAdmin(element, { ...options, plugins: enabledAdminPlugins(options.plugins ?? {}, config) });
}
