import { createFileRoute, Link } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'

import { AuthFooter, AuthHeader, authLinkClass } from '@/components/auth/auth-page'

/*
 * Where the browser lands after `Delete my account` (DeleteAccountDialog):
 * the account is gone and the session cookies are cleared. Open to anyone
 * (it says nothing about who), never cached (/auth/* is private).
 */
export const Route = createFileRoute('/auth/account-deleted')({
  head: () => ({ meta: [{ title: 'Account deleted' }] }),
  component: AccountDeletedPage,
})

function AccountDeletedPage() {
  return (
    <div className="space-y-8" data-testid="account-deleted">
      <AuthHeader
        eyebrow="Account"
        title="Your account is deleted"
        description="Your profile, sign-in methods, newsletter subscription and the messages you sent us are gone, and you are signed out everywhere."
      />
      <p role="status" className="bg-accent/60 flex items-start gap-3 rounded-xl p-5 text-sm">
        <CircleCheck aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
        <span className="text-muted-foreground text-pretty">
          Backups are overwritten on their usual schedule. If you sign up again later, it will be a new account.
        </span>
      </p>
      <AuthFooter>
        <Link to="/" className={authLinkClass}>
          Back to the home page
        </Link>
      </AuthFooter>
    </div>
  )
}
