import { AUTH_FEATURES } from '@cms/shared'
import type { AppAction, AppResource } from '@cms/shared/auth-access'
import { useCallback, type ReactNode } from 'react'

import { authClient } from '@/lib/auth/client'

/**
 * `can(resource, action)` for the signed-in user's role
 * (`@cms/shared/auth-access`). UI only: Strapi's `can` policy decides. Always
 * false when access control is off or nobody is signed in.
 */
export function useCan() {
  const { data } = authClient.useSession()
  const role = data?.user.role ?? null
  return useCallback(
    <R extends AppResource>(resource: R, action: AppAction<R>) =>
      AUTH_FEATURES.accessControl && authClient.can(resource, action, role),
    [role],
  )
}

interface CanProps<R extends AppResource> {
  resource: R
  action: AppAction<R>
  children: ReactNode
  /** Shown instead when not allowed. */
  fallback?: ReactNode
}

/** Renders `children` only when the user's role may do `action` on `resource`. */
export function Can<R extends AppResource>({ resource, action, children, fallback = null }: CanProps<R>) {
  const can = useCan()
  return <>{can(resource, action) ? children : fallback}</>
}
