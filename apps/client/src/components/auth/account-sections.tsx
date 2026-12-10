import { AUTH_FEATURES } from '@cms/shared'
import type { AuthResult } from '@cms/strapi-client/auth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { authErrorMessage } from '@/lib/auth/errors'
import { LINK_EMAIL_CALLBACK } from '@/lib/auth/features'

import { MagicLinkForm, OAuthButtons, PhoneOtpForm, providerName } from './sign-in-forms'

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

const IDENTITY_LABELS: Record<string, string> = {
  local: 'Email and password',
  magic_link: 'Email link',
  phone: 'Phone',
}

const date = (value?: string | null) => (value ? new Date(value).toLocaleString() : undefined)

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t pt-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/** The account's sign-in methods, and ways to add more. */
export function IdentitiesSection() {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState<'phone' | 'email' | null>(null)
  const identities = useQuery(accountQueries.identities())
  const linked = new Set(identities.data?.map((identity) => identity.provider))
  const linkable = AUTH_FEATURES.oauth.filter((provider) => !linked.has(provider))

  return (
    <Section title="Sign-in methods">
      {identities.isPending ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : identities.error ? (
        <p className="text-destructive text-sm">{authErrorMessage(identities.error as never)}</p>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {identities.data.map((identity) => (
            <li key={identity.documentId} className="flex items-center justify-between gap-4 px-3 py-2">
              <span>
                {IDENTITY_LABELS[identity.provider] ?? providerName(identity.provider)}
                <span className="text-muted-foreground"> {identity.email ?? identity.phone ?? ''}</span>
              </span>
              {identity.verifiedAt && <Badge variant="secondary">Verified</Badge>}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {AUTH_FEATURES.phoneOtp && (
          <Button variant="outline" size="sm" onClick={() => setAdding(adding === 'phone' ? null : 'phone')}>
            Add a phone number
          </Button>
        )}
        {AUTH_FEATURES.magicLink && (
          <Button variant="outline" size="sm" onClick={() => setAdding(adding === 'email' ? null : 'email')}>
            Add an email
          </Button>
        )}
      </div>
      {adding === 'phone' && (
        <PhoneOtpForm
          mode="link"
          onSignedIn={async () => {
            setAdding(null)
            await queryClient.invalidateQueries({ queryKey: accountQueryKeys.identities })
          }}
        />
      )}
      {adding === 'email' && (
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">We will email a link to the new address; opening it adds the address.</p>
          <MagicLinkForm callbackURL={LINK_EMAIL_CALLBACK} />
        </div>
      )}
      <OAuthButtons providers={linkable} callbackURL="/account" mode="link" />
    </Section>
  )
}

/** Devices signed in to the account; any but this one can be signed out. */
export function SessionsSection() {
  const sessions = useQuery(accountQueries.sessions())
  const revoke = useMutation({
    mutationFn: (id: string) => unwrap(authClient.revokeSession({ id })),
    meta: { invalidates: [['get', '/auth/sessions']] },
  })

  return (
    <Section title="Devices">
      {sessions.isPending ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : sessions.error ? (
        <p className="text-destructive text-sm">{authErrorMessage(sessions.error as never)}</p>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {sessions.data.map((session) => (
            <li key={session.id} className="flex items-center justify-between gap-4 px-3 py-2">
              <span>
                {session.deviceName ?? 'Unknown device'}
                <span className="text-muted-foreground block text-xs">
                  {session.loginAt && `Signed in ${date(session.loginAt)}`}
                  {session.lastActiveAt && ` · active ${date(session.lastActiveAt)}`}
                </span>
              </span>
              {session.current ? (
                <Badge>This device</Badge>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending && revoke.variables === session.id}
                  onClick={() => revoke.mutate(session.id)}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {revoke.error && <p className="text-destructive text-sm">{authErrorMessage(revoke.error as never)}</p>}
    </Section>
  )
}
