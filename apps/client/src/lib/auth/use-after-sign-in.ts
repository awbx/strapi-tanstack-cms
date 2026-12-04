import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'

import { nextUrlSchema } from '@/lib/session/next-url'

import { DEFAULT_SIGNED_IN_PATH } from './features'

/**
 * After a sign-in: reload the route data (guards see the new session) and go
 * to `nextUrl` (or the `target` given at call time), checked again so it can
 * only be a path on this site.
 */
export function useAfterSignIn(nextUrl: string | undefined) {
  const router = useRouter()
  return useCallback(async (override?: string) => {
    const target = nextUrlSchema.parse(override ?? nextUrl) ?? DEFAULT_SIGNED_IN_PATH
    await router.invalidate()
    await router.navigate({ href: target, replace: true })
  }, [router, nextUrl])
}
