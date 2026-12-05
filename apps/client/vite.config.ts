import { sentryVitePlugin } from '@sentry/vite-plugin'
import { defineConfig, loadEnv, type PluginOption } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import viteTsConfigPaths from 'vite-tsconfig-paths'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

/*
 * Uploads the hidden source maps to GlitchTip (Sentry-compatible) when the CI
 * image build passes the upload variables; anywhere else the build goes on
 * without it. The maps are deleted once uploaded, never served.
 */
function sourcemapUpload(env: Record<string, string>): PluginOption {
  const { SENTRY_URL, SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT, APP_VERSION } = env
  if (!SENTRY_URL || !SENTRY_AUTH_TOKEN || !SENTRY_ORG || !SENTRY_PROJECT) return null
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

const config = defineConfig(({ mode }) => ({
  build: { sourcemap: 'hidden' },
  /*
   * @cms/shared's E2E override of the auth switches (CMS_FEATURES_AUTH, see
   * packages/shared/src/features.ts), inlined at build time into the browser
   * and server bundles alike. Empty (no override) unless the build sets it.
   */
  define: {
    'process.env.CMS_FEATURES_AUTH': JSON.stringify(process.env.CMS_FEATURES_AUTH ?? ''),
  },
  plugins: <PluginOption[]>[
    devtools(),
    nitro(),
    // this is the plugin that enables path aliases
    viteTsConfigPaths({
      projects: ['./tsconfig.json'],
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    sourcemapUpload({ ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>),
  ],
}))

export default config
