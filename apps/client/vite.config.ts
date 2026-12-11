import { sentryVitePlugin } from '@sentry/vite-plugin'
import { defineConfig, loadEnv, type PluginOption } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

/*
 * Uploads the hidden source maps to GlitchTip (Sentry-compatible) when the CI
 * image build passes the upload variables; anywhere else the build goes on
 * without it. The maps are deleted once uploaded, never served.
 */
const uploadsSourcemaps = (env: Record<string, string>) =>
  !!(env.SENTRY_URL && env.SENTRY_AUTH_TOKEN && env.SENTRY_ORG && env.SENTRY_PROJECT)

function sourcemapUpload(env: Record<string, string>): PluginOption {
  const { SENTRY_URL, SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT, APP_VERSION } = env
  if (!uploadsSourcemaps(env)) return null
  return sentryVitePlugin({
    url: SENTRY_URL,
    authToken: SENTRY_AUTH_TOKEN,
    org: SENTRY_ORG,
    project: SENTRY_PROJECT,
    release: { name: APP_VERSION },
    sourcemaps: { filesToDeleteAfterUpload: ['**/*.map'] },
    telemetry: false,
  })
}

const config = defineConfig(({ mode }) => {
  // The shell's variables over apps/client/.env's (no prefix: all of them).
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>
  return {
    // Source maps only when they are uploaded (and deleted) above: a build
    // without the upload settings (local `pnpm build`, any non-CI deploy)
    // must not leave them in .output/public, where they would be served.
    build: { sourcemap: uploadsSourcemaps(env) ? 'hidden' : false },
    // `pnpm dev:serve`'s gateway (nginx.dev.conf) sends Host: dev.test; Vite
    // only answers localhost by default.
    server: { allowedHosts: ['dev.test'] },
    // The `@/` alias and the other tsconfig.json paths, resolved by Vite.
    resolve: { tsconfigPaths: true },
    /*
     * @cms/shared's E2E override of the auth switches (CMS_FEATURES_AUTH, see
     * packages/shared/src/features.ts), inlined at build time into the browser
     * and server bundles alike. Empty (no override) unless the build or
     * apps/client/.env sets it (local auth testing: match apps/strapi/.env).
     */
    define: {
      'process.env.CMS_FEATURES_AUTH': JSON.stringify(env.CMS_FEATURES_AUTH ?? ''),
      'process.env.CMS_FEATURES_CONSENT': JSON.stringify(env.CMS_FEATURES_CONSENT ?? ''),
      'process.env.CMS_FEATURES_WORKFLOW_EXAMPLE': JSON.stringify(env.CMS_FEATURES_WORKFLOW_EXAMPLE ?? ''), // workflow-example
      // Site search on or off (FEATURES.search), the same value as Strapi's.
      'process.env.CMS_FEATURES_SEARCH': JSON.stringify(env.CMS_FEATURES_SEARCH ?? ''),
      'process.env.CMS_FEATURES_NEWSLETTER': JSON.stringify(env.CMS_FEATURES_NEWSLETTER ?? ''),
      // The form builder on or off (FEATURES.forms), the same value as Strapi's.
      'process.env.CMS_FEATURES_FORMS': JSON.stringify(env.CMS_FEATURES_FORMS ?? ''),
    },
    plugins: <PluginOption[]>[
      devtools(),
      // src/nitro/check-env.ts: required settings checked when the server starts.
      nitro({ plugins: ['./src/nitro/check-env.ts'] }),
      tailwindcss(),
      tanstackStart(),
      viteReact(),
      sourcemapUpload(env),
    ],
  }
})

export default config
