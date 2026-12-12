/**
 * Strapi as the browser reaches it (media, uploaded files), known at run
 * time: the server reads STRAPI_PUBLIC_URL when it starts, the browser gets
 * the same value from /app-config (src/lib/app-config.ts), so a page renders
 * the same URLs on both sides. Never baked into the bundle.
 */
import { runtimeConfig, strapiPublicUrlFrom } from './app-config'

/** Without a setting: a local Strapi (`pnpm dev`). */
export const DEFAULT_STRAPI_PUBLIC_URL = 'http://localhost:1337'

export function strapiPublicUrl(): string {
  if (typeof window === 'undefined') return strapiPublicUrlFrom(process.env) ?? DEFAULT_STRAPI_PUBLIC_URL
  return runtimeConfig().PUBLIC_STRAPI_URL ?? DEFAULT_STRAPI_PUBLIC_URL
}
