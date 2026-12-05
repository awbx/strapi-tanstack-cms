import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requireFeature } from '@/lib/auth/features'

/* Every /auth page: not found while end-user auth is off (FEATURES.auth.enabled). */
export const Route = createFileRoute('/auth')({
  beforeLoad: () => requireFeature(AUTH_FEATURES.enabled),
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  component: AuthLayout,
})

function AuthLayout() {
  return (
    <section className="container mx-auto max-w-md px-4 py-16">
      <Outlet />
    </section>
  )
}
