import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'

import { nextUrlSchema } from '@/lib/session/next-url'

import { authClient } from './client'
import { DEFAULT_SIGNED_IN_PATH } from './features'

/**
 * The session changed (sign-in, sign-out): forget the cached session and the
 * account's own queries (/auth/*: identities, devices), then reload the route
 * data, so the root's beforeLoad fetches the session again and the guards see
 * the new one. Another user signing in here never sees the last one's lists.
 */
export function useReloadSession() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return useCallback(async () => {
    queryClient.removeQueries({ queryKey: authClient.sessionQueryKey })
    queryClient.removeQueries({
      predicate: ({ queryKey }) => typeof queryKey[1] === 'string' && queryKey[1].startsWith('/auth/'),
    })
    await router.invalidate()
  }, [router, queryClient])
}

/**
 * After a sign-in: reload the route data (guards see the new session) and go
 * to `nextUrl` (or the `target` given at call time), checked again so it can
 * only be a path on this site.
 */
export function useAfterSignIn(nextUrl: string | undefined) {
  const router = useRouter()
  const reloadSession = useReloadSession()
  return useCallback(async (override?: string) => {
    const target = nextUrlSchema.parse(override ?? nextUrl) ?? DEFAULT_SIGNED_IN_PATH
    await reloadSession()
    await router.navigate({ href: target, replace: true })
  }, [router, nextUrl, reloadSession])
}
