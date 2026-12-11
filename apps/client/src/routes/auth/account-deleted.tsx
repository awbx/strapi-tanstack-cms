import { createFileRoute, Link } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'

import { AuthFooter, AuthHeader, authLinkClass } from '@/components/auth/auth-page'
import { useT } from '@/lib/i18n/use-t'
import { translatorOf } from '@/lib/i18n/translate'

/*
 * Where the browser lands after `Delete my account` (DeleteAccountDialog):
 * the account is gone and the session cookies are cleared. Open to anyone
 * (it says nothing about who), never cached (/auth/* is private).
 */
export const Route = createFileRoute('/auth/account-deleted')({
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('account.deletedPage.meta') }] }),
  component: AccountDeletedPage,
})

function AccountDeletedPage() {
  const t = useT()
  return (
    <div className="space-y-8" data-testid="account-deleted">
      <AuthHeader
        eyebrow={t('account.deletedPage.eyebrow')}
        title={t('account.deletedPage.title')}
        description={t('account.deletedPage.text')}
      />
      <p role="status" className="bg-accent/60 flex items-start gap-3 rounded-xl p-5 text-sm">
        <CircleCheck aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
        <span className="text-muted-foreground text-pretty">
          {t('account.deletedPage.backups')}
        </span>
      </p>
      <AuthFooter>
        <Link to="/" className={authLinkClass}>
          {t('common.homePage')}
        </Link>
      </AuthFooter>
    </div>
  )
}
