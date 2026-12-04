import { AUTH_FEATURES } from '@cms/shared'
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
