import { definePlugin } from 'nitro'

import { checkSiteUrl } from '../lib/security/site-url'

/*
 * Runs when the production server starts, before the first request
 * (vite.config.ts registers it with Nitro): a missing SITE_URL stops the
 * process with a clear message instead of failing every request.
 */
export default definePlugin(() => {
  try {
    checkSiteUrl(process.env)
  } catch (error) {
    console.error(`[config] ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
})
