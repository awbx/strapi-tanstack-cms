import { AUTH_FEATURES } from '@cms/shared'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { authClient } from '@/lib/auth/client'

/** "Sign in" or "Account" in the header; nothing while end-user auth is off. */
export function AccountLink({ className }: { className?: string }) {
  if (!AUTH_FEATURES.enabled) return null
  return <SessionLink className={className} />
}

function SessionLink({ className }: { className?: string }) {
  const { data: session } = authClient.useSession()
  const classes = className ?? 'text-sm font-medium hover:text-primary transition-colors'
  return session ? (
    <Link to="/account" className={classes}>
      Account
    </Link>
  ) : (
    <Link to="/auth/sign-in" search={{}} className={classes}>
      Sign in
    </Link>
  )
}

/** A site path into the sign-in pages (/auth/...), e.g. the CMS header's "Sign up" button. */
export const isAuthPath = (url: string | null | undefined) => !!url && /^\/auth(\/|$|\?)/.test(url)

/**
 * Whether a CMS link to `url` applies to this visitor: links into /auth/...
 * only while end-user auth is on (those pages 404 otherwise) and only to
 * signed-out visitors (no "Sign up" for someone signed in). Other links always.
 */
export function useAuthLinkVisible(url: string | null | undefined) {
  const auth = isAuthPath(url)
  // The session is server-rendered (root beforeLoad): no flash either way.
  const { data: session } = useQuery({ ...authClient.sessionQueryOptions(), enabled: auth && AUTH_FEATURES.enabled })
  if (!auth) return true
  return AUTH_FEATURES.enabled && !session
}
