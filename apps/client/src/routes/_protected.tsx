import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { requireFeature } from '@/lib/auth/features'
import { getUserSession } from '@/lib/session/session'

/*
 * Pages for signed-in users go under _protected/. Without a session the
 * visitor is sent to sign in, and brought back here afterwards (nextUrl).
 * Not found at all while end-user auth is off.
 */
export const Route = createFileRoute('/_protected')({
  beforeLoad: async ({ location }) => {
    requireFeature(AUTH_FEATURES.enabled)
    const user = await getUserSession()
    if (!user) {
      throw redirect({ to: '/auth/sign-in', search: { nextUrl: location.href } })
    }
    return { user }
  },
  component: Outlet,
})
