import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'

import { getUserSession } from '@/lib/session/session'

/*
 * Pages for signed-in users go under _protected/. Without a session the
 * visitor is sent to sign in, and brought back here afterwards (nextUrl).
 */
export const Route = createFileRoute('/_protected')({
  beforeLoad: async ({ location }) => {
    const user = await getUserSession()
    if (!user) {
      throw redirect({ to: '/auth/sign-in', search: { nextUrl: location.href } })
    }
    return { user }
  },
  component: Outlet,
})
