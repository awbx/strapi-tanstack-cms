import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'

import { authClient } from './client'
import { afterSignInTargetFn } from './server-fns'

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
 * After a sign-in (password, sign-up, reset, magic link, phone code, OAuth
 * callback): the server decides where to go (`afterSignInTargetFn`) from the
 * session the sign-in has just set and the skip cookie: `nextUrl` (or the
 * `target` given at call time, a local path), or the complete-profile page
 * first with `nextUrl` kept (lib/auth/profile.ts). Here: reload the route
 * data so the guards see the new session, and go there.
 */
export function useAfterSignIn(nextUrl: string | undefined) {
  const router = useRouter()
  const reloadSession = useReloadSession()
  return useCallback(
    async (override?: string) => {
      const target = await afterSignInTargetFn({ data: { nextUrl: override ?? nextUrl } })
      await reloadSession()
      if ('href' in target) await router.navigate({ href: target.href, replace: true })
      else await router.navigate({ ...target, replace: true })
    },
    [router, nextUrl, reloadSession],
  )
}
