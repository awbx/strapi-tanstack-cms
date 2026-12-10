import { createIsomorphicFn } from '@tanstack/react-start'

import { PROFILE_SKIP_COOKIE } from './profile'
import { profileSkippedForFn } from './server-fns'

/*
 * "Skip for now" as the router sees it: the user id in the httpOnly skip
 * cookie (lib/auth/profile.ts), read by the server and handed to the
 * browser with the page (query cache), so the `_protected` guard decides the
 * same on a client navigation without reading cookies. `skipProfileFn` sets
 * the cookie; the page then writes its answer here.
 */

export const PROFILE_SKIP_QUERY_KEY = ['auth', 'profile-skip'] as const

const readProfileSkip = createIsomorphicFn()
  .server(async (): Promise<string | null> => {
    const { getCookie } = await import('@tanstack/react-start/server')
    return getCookie(PROFILE_SKIP_COOKIE) || null
  })
  // Only when the cache has nothing (the server render normally fills it).
  .client(async (): Promise<string | null> => profileSkippedForFn())

export const profileSkipQueryOptions = () => ({
  queryKey: PROFILE_SKIP_QUERY_KEY,
  queryFn: () => readProfileSkip(),
  // Changes only through skipProfileFn, whose answer is written into the cache.
  staleTime: Infinity,
})
