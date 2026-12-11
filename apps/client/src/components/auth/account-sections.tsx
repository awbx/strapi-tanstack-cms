import { AUTH_FEATURES } from '@cms/shared'
import type { AuthResult } from '@cms/strapi-client/auth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, KeyRound, LogOut, Mail, Monitor, Phone, Plus, Smartphone, X } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { authErrorMessage } from '@/lib/auth/errors'
import { LINK_EMAIL_CALLBACK } from '@/lib/auth/features'
import { cn } from '@/lib/utils'

import { ProviderLogo } from './provider-logos'
import { MagicLinkForm, OAuthButtons, PhoneOtpForm, providerName } from './sign-in-forms'
import { useT } from '@/lib/i18n/use-t'

const unwrap = async <T,>(result: Promise<AuthResult<T>>) => {
  const { data, error } = await result
  if (error) throw error
  return data
}

/** The account page's lists, prefetched by its loader (server-rendered, no "Loading…" flash). */
export const accountQueries = {
  identities: () => ({ queryKey: accountQueryKeys.identities, queryFn: () => unwrap(authClient.listAccounts()) }),
  sessions: () => ({ queryKey: accountQueryKeys.sessions, queryFn: () => unwrap(authClient.listSessions()) }),
}

/* Under the `$api` prefixes of their routes, so `meta.invalidates` can name them. */
export const accountQueryKeys = {
  identities: ['get', '/auth/identities', { account: true }] as const,
  sessions: ['get', '/auth/sessions', { account: true }] as const,
}

const IDENTITY_PROVIDERS = ['local', 'magic_link', 'phone'] as const

const IDENTITY_ICONS: Record<string, typeof Mail> = { local: KeyRound, magic_link: Mail, phone: Phone }

const PROVIDER_LOGO = new Set(['microsoft', 'google'])


/** One settings card on the account page: a title, a line on what it is for, then its content. */
export function SettingsCard({
  id,
  title,
  description,
  children,
  tone,
}: {
  id?: string
  title: string
  description?: string
  children: React.ReactNode
  tone?: 'destructive'
}) {
  const headingId = id ? `${id}-title` : undefined
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        'bg-card text-card-foreground scroll-mt-24 rounded-2xl border shadow-xs',
        tone === 'destructive' && 'border-destructive/30',
      )}
    >
      <header className="space-y-1 px-5 pt-6 sm:px-8 sm:pt-7">
        <h2 id={headingId} className={cn('text-2xl font-semibold', tone === 'destructive' && 'text-destructive')}>
          {title}
        </h2>
        {description && <p className="text-muted-foreground max-w-prose text-sm text-pretty">{description}</p>}
      </header>
      <div className="space-y-5 px-5 pt-5 pb-6 sm:px-8 sm:pb-8">{children}</div>
    </section>
  )
}

function ListState({ error }: { error?: unknown }) {
  const t = useT()
  if (!error) return <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
  return (
    <p role="alert" className="text-destructive flex items-center gap-2 text-sm">
      <CircleAlert aria-hidden className="size-4 shrink-0" />
      {authErrorMessage(error as never, t)}
    </p>
  )
}

/** The icon tile at the start of a list row. */
function RowIcon({ icon: Icon, highlight }: { icon: typeof Mail; highlight?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-full',
        highlight ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
      )}
    >
      <Icon className="size-4" />
    </span>
  )
}

/** The account's sign-in methods, and ways to add more. */
export function IdentitiesSection() {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState<'phone' | 'email' | null>(null)
  const identities = useQuery(accountQueries.identities())
  const linked = new Set(identities.data?.map((identity) => identity.provider))
  const linkable = AUTH_FEATURES.oauth.filter((provider) => !linked.has(provider))
  const unlink = useMutation({
    mutationFn: (documentId: string) => unwrap(authClient.unlinkAccount({ documentId })),
    meta: { invalidates: [['get', '/auth/identities']] },
  })
  const t = useT()
  const identityLabel = (provider: string) => {
    const known = IDENTITY_PROVIDERS.find((p) => p === provider)
    return known ? t(`account.identity.${known}`) : providerName(provider)
  }

  return (
    <SettingsCard
      id="sign-in-methods"
      title={t('account.methods')}
      description={t('account.methodsText')}
    >
      {identities.isPending || identities.error ? (
        <ListState error={identities.error} />
      ) : identities.data.length === 0 ? (
        <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-5 text-center text-sm">
          {t('account.noMethods')}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {identities.data.map((identity) => (
            <li key={identity.documentId} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
              {PROVIDER_LOGO.has(identity.provider) ? (
                <span aria-hidden className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-full">
                  <ProviderLogo provider={identity.provider} className="size-4" />
                </span>
              ) : (
                <RowIcon icon={IDENTITY_ICONS[identity.provider] ?? KeyRound} />
              )}
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-medium">{identityLabel(identity.provider)}</span>
                <span className="text-muted-foreground block truncate"> {identity.email ?? identity.phone ?? ''}</span>
              </span>
              {identity.verifiedAt && (
                <Badge variant="outline" className="text-muted-foreground shrink-0 font-medium">
                  {t('account.verified')}
                </Badge>
              )}
              {!IDENTITY_PROVIDERS.some((p) => p === identity.provider) && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30"
                  aria-label={t('auth.oauth.unlinkLabel', { provider: identityLabel(identity.provider) })}
                  disabled={unlink.isPending && unlink.variables === identity.documentId}
                  onClick={() => unlink.mutate(identity.documentId)}
                >
                  <X aria-hidden />
                  {t('auth.oauth.unlink')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {unlink.error && <ListState error={unlink.error} />}

      {(AUTH_FEATURES.phoneOtp || AUTH_FEATURES.magicLink || linkable.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {AUTH_FEATURES.phoneOtp && (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={adding === 'phone'}
              onClick={() => setAdding(adding === 'phone' ? null : 'phone')}
            >
              {adding === 'phone' ? <X aria-hidden /> : <Plus aria-hidden />}
              {t('account.addPhone')}
            </Button>
          )}
          {AUTH_FEATURES.magicLink && (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={adding === 'email'}
              onClick={() => setAdding(adding === 'email' ? null : 'email')}
            >
              {adding === 'email' ? <X aria-hidden /> : <Plus aria-hidden />}
              {t('account.addEmail')}
            </Button>
          )}
          <OAuthButtons providers={linkable} callbackURL="/account" mode="link" />
        </div>
      )}
      {adding === 'phone' && (
        <div className="bg-muted/50 rounded-xl border p-5">
          <PhoneOtpForm
            mode="link"
            onSignedIn={async () => {
              setAdding(null)
              await queryClient.invalidateQueries({ queryKey: accountQueryKeys.identities })
            }}
          />
        </div>
      )}
      {adding === 'email' && (
        <div className="bg-muted/50 space-y-4 rounded-xl border p-5">
          <p className="text-muted-foreground text-sm">{t('account.addEmailText')}</p>
          <MagicLinkForm callbackURL={LINK_EMAIL_CALLBACK} />
        </div>
      )}
    </SettingsCard>
  )
}

/** Devices signed in to the account; any but this one can be signed out. */
export function SessionsSection() {
  const sessions = useQuery(accountQueries.sessions())
  const revoke = useMutation({
    mutationFn: (id: string) => unwrap(authClient.revokeSession({ id })),
    meta: { invalidates: [['get', '/auth/sessions']] },
  })
  const t = useT()

  return (
    <SettingsCard
      id="devices"
      title={t('account.devices')}
      description={t('account.devicesText')}
    >
      {sessions.isPending || sessions.error ? (
        <ListState error={sessions.error} />
      ) : (
        <ul className="divide-y rounded-xl border">
          {sessions.data.map((session) => (
            <li
              key={session.id}
              className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3', session.current && 'bg-accent/40')}
            >
              <RowIcon
                icon={/iphone|android|mobile|ipad/i.test(session.deviceName ?? '') ? Smartphone : Monitor}
                highlight={session.current}
              />
              <span className="min-w-0 flex-1 text-sm">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {session.deviceName ?? t('account.unknownDevice')}
                  {session.current && <Badge className="hover:bg-primary">{t('account.thisDevice')}</Badge>}
                </span>
                <span className="text-muted-foreground block text-xs">
                  {session.loginAt && t('account.signedInAt', { date: t.dateTime(session.loginAt) })}
                  {session.lastActiveAt && ` · ${t('account.activeAt', { date: t.dateTime(session.lastActiveAt) })}`}
                </span>
              </span>
              {!session.current && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30 ml-auto"
                  disabled={revoke.isPending && revoke.variables === session.id}
                  onClick={() => revoke.mutate(session.id)}
                >
                  <LogOut aria-hidden />
                  {t('account.signOut')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {revoke.error && <ListState error={revoke.error} />}
    </SettingsCard>
  )
}
