/**
 * Strapi merges this into its admin Vite config (src/admin/vite.config.*).
 *
 * Production builds (`strapi build`) carry no URL: see ./runtime/build.ts
 * for how the admin finds its base path and backend at run time. Every
 * build (and `strapi develop`) starts the admin through
 * ./runtime/render-admin.ts, which leaves out the plugins the server did not
 * load (src/utils/admin-runtime-config.ts).
 */
import path from 'node:path';

import { ADMIN_ENV_GLOBAL, adminBootScript, BOOT_SCRIPT, rewriteAdminHtml } from './runtime/build';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Config = Record<string, any>;
type OutputBundle = Record<string, { type: string; fileName: string; source?: string | Uint8Array }>;

const RENDER_ADMIN = path.join(__dirname, 'runtime', 'render-admin.ts').split(path.sep).join('/');

/** Strapi's generated entry imports renderAdmin from ./runtime/render-admin.ts instead. */
const runtimePlugins = {
  name: 'cms:admin-runtime-plugins',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!id.split(path.sep).join('/').endsWith('/.strapi/client/app.js')) return null;
    const next = code.replace(/(import\s*\{\s*renderAdmin\s*\}\s*from\s*)(["'])@strapi\/strapi\/admin\2/, `$1"${RENDER_ADMIN}"`);
    if (next === code) throw new Error('cms admin build: renderAdmin import not found in .strapi/client/app.js');
    return { code: next, map: null };
  },
};

/** index.html → the boot script (./runtime/build.ts), with the env Strapi baked. */
function runtimeBase(env: Record<string, string>) {
  return {
    name: 'cms:admin-runtime-base',
    apply: 'build' as const,
    enforce: 'post' as const,
    generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void }, _options: unknown, bundle: OutputBundle) {
      const html = Object.values(bundle).find((file) => file.type === 'asset' && file.fileName.endsWith('index.html'));
      if (!html) throw new Error('cms admin build: index.html not found in the bundle');
      const { html: rewritten, tags } = rewriteAdminHtml(String(html.source));
      html.source = rewritten;
      this.emitFile({ type: 'asset', fileName: BOOT_SCRIPT, source: adminBootScript(env, tags) });
    },
  };
}

export default (config: Config): Config => {
  const plugins = [...(config.plugins ?? []), runtimePlugins];
  if (config.mode !== 'production') return { ...config, plugins };
  const baked = typeof config.define?.['process.env'] === 'string' ? JSON.parse(config.define['process.env']) : {};
  return {
    ...config,
    base: './',
    define: { ...config.define, 'process.env': ADMIN_ENV_GLOBAL },
    plugins: [...plugins, runtimeBase(baked)],
  };
};
