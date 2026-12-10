import { createIsomorphicFn } from '@tanstack/react-start'

import { runtimeConfig } from '@/lib/app-config'

import { indexingEnabled } from './indexing'

/** Whether search engines may index the site: the server's env, in the browser the runtime config it was given. */
export const readSiteIndexing = createIsomorphicFn()
  .server((): boolean => indexingEnabled(process.env))
  .client((): boolean => runtimeConfig().PUBLIC_SITE_INDEXING === true)

/** The root's `<meta name="robots">` while indexing is off: no page of a non-production site gets indexed, even when linked. */
export function siteRobotsMeta(indexing: boolean): Array<{ name: string; content: string }> {
  return indexing ? [] : [{ name: 'robots', content: 'noindex' }]
}
