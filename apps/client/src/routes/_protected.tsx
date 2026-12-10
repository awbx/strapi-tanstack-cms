import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { requireFeature } from '@/lib/auth/features'
import { profileRedirect, profileSkippedFor } from '@/lib/auth/profile'

/*
 * Pages for signed-in users go under _protected/. Without a session the
 * visitor is sent to sign in, and brought back here afterwards (nextUrl).
 * A user with an incomplete profile is sent to complete it first, unless
 * they skipped it in this browser session (lib/auth/profile.ts).
 * Not found at all while end-user auth is off.
 */
export const Route = createFileRoute('/_protected')({
  // The root's session (already in the query cache, server-rendered).
  beforeLoad: async ({ location, context: { session } }) => {
    requireFeature(AUTH_FEATURES.enabled)
    const user = session?.user
    if (!user) {
      throw redirect({ to: '/auth/sign-in', search: { nextUrl: location.href } })
    }
    const profile = profileRedirect(user, location.href, await profileSkippedFor())
    if (profile) throw redirect(profile)
    return { user }
  },
  component: Outlet,
})
