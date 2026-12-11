import { createIsomorphicFn } from '@tanstack/react-start'

import { GONE_HEADER } from './redirects'

/**
 * Whether the server entry marked this request's path gone (410, Strapi's
 * redirects): the root route then renders the "gone" page. Server only; the
 * browser keeps the server's answer (the root's context is handed over with
 * the page), and its own navigations are not checked.
 */
export const readGone = createIsomorphicFn()
  .server(async (): Promise<boolean> => {
    const { getRequestHeader } = await import('@tanstack/react-start/server')
    return getRequestHeader(GONE_HEADER) === '1'
  })
  .client(async (): Promise<boolean> => false)
