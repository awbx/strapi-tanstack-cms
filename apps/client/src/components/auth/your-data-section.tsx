import { AUTH_FEATURES, type OAuthProvider } from '@cms/shared'
import { isStrapiError } from '@cms/strapi-client'
import type { SessionUser, StrapiAuthError } from '@cms/strapi-client/auth'
import { accountReauthRequestSchema, type AccountReauthRequest } from '@cms/strapi-schemas/auth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { CircleAlert, Download, MailCheck, ShieldAlert, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  ACCOUNT_DELETED_PATH,
  accountDataQueries,
  confirmPassword,
  DELETE_ACCOUNT_CALLBACK,
  downloadMyData,
} from '@/lib/auth/account-data'
import { authClient } from '@/lib/auth/client'
import { authErrorMessage } from '@/lib/auth/errors'
import { deleteAccountFn } from '@/lib/auth/server-fns'
import { useReloadSession } from '@/lib/auth/use-after-sign-in'

import { accountQueries, SettingsCard } from './account-sections'
import { setAuthError } from './form-errors'
import { OAuthButtons, PhoneOtpForm } from './sign-in-forms'
import { useT } from '@/lib/i18n/use-t'
import { Trans } from '@/lib/i18n/use-t'
import type { Translator } from '@/lib/i18n/translate'
import { useSchemaResolver } from '@/components/forms/resolver'

/** What deleting the account removes, in the dialog and the card. */
const deleted = (t: Translator) => [t('account.data.deleted.profile'), t('account.data.deleted.newsletter'), t('account.data.deleted.messages')]

/** Words for any failure: Strapi's (with its auth code), or the network's. */
const messageOf = (error: unknown, t: Translator) =>
  isStrapiError(error) ? authErrorMessage(error as StrapiAuthError, t) : t('auth.errors.generic')

/** Phone sign-ups carry a placeholder address no mail reaches. */
const deliverable = (email: string | null | undefined) => !!email && !/\.invalid$/i.test(email)

function ErrorLine({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-destructive flex items-center gap-2 text-sm">
      <CircleAlert aria-hidden className="size-4 shrink-0" />
      {children}
    </p>
  )
}

/**
 * "Your data" on the account page (GDPR): download everything the site holds
 * about you, or delete the account. `confirmDelete` opens the deletion again
 * when a re-authentication (magic link, provider) comes back to the page.
 */
export function YourDataSection({ user, confirmDelete = false }: { user: SessionUser; confirmDelete?: boolean }) {
  const [open, setOpen] = useState(confirmDelete)
  const download = useMutation({ mutationFn: downloadMyData })
  const t = useT()

  return (
    <SettingsCard
      id="your-data"
      title={t('account.sectionData')}
      description={t('account.data.text')}
      tone="destructive"
    >
      <div className="flex flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 text-sm">
          <p className="font-medium">{t('account.data.download')}</p>
          <p className="text-muted-foreground text-pretty">{t('account.data.downloadText')}</p>
        </div>
        <Button variant="outline" className="shrink-0" disabled={download.isPending} onClick={() => download.mutate()}>
          <Download aria-hidden />
          {download.isPending ? t('account.data.preparing') : t('account.data.download')}
        </Button>
      </div>
      {download.error && <ErrorLine>{messageOf(download.error, t)}</ErrorLine>}

      <div className="border-destructive/30 flex flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 text-sm">
          <p className="font-medium">{t('account.data.delete')}</p>
          <p className="text-muted-foreground text-pretty">{t('account.data.deleteText', { items: t.list(deleted(t)) })}</p>
        </div>
        <Button
          variant="outline"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/40 shrink-0"
          onClick={() => setOpen(true)}
        >
          <Trash2 aria-hidden />
          {t('account.data.delete')}
        </Button>
      </div>

      <DeleteAccountDialog user={user} open={open} onOpenChange={setOpen} />
    </SettingsCard>
  )
}

/** Confirm it is you (password, or a fresh sign-in), then delete for good. */
export function DeleteAccountDialog({
  user,
  open,
  onOpenChange,
}: {
  user: SessionUser
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const reauth = useQuery({ ...accountDataQueries.reauth(), enabled: open })
  const confirmed = reauth.data?.recentSignIn === true
  const minutes = Math.round((reauth.data?.maxAgeSeconds ?? 600) / 60)
  const t = useT()

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-h-[90svh] overflow-y-auto" data-testid="delete-account-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert aria-hidden className="text-destructive size-5" />
            {t('account.data.dialogTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>{t('account.data.permanent')}</p>
              <ul className="list-disc space-y-1 ps-5">
                {deleted(t).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p>{t('account.data.requestsStay')}</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {reauth.isPending ? (
          <p className="text-muted-foreground text-sm">{t('account.data.checkingSession')}</p>
        ) : reauth.error ? (
          <ErrorLine>{messageOf(reauth.error, t)}</ErrorLine>
        ) : confirmed ? (
          <FinalConfirmation onCancel={() => onOpenChange(false)} onReauthNeeded={() => void reauth.refetch()} />
        ) : reauth.data.method === 'password' ? (
          <PasswordStep minutes={minutes} onConfirmed={() => void reauth.refetch()} />
        ) : (
          <SignInAgainStep user={user} minutes={minutes} onSignedIn={() => void reauth.refetch()} />
        )}

        {!confirmed && (
          <AlertDialogFooter>
            <AlertDialogCancel>{t('account.data.cancel')}</AlertDialogCancel>
          </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Accounts with a password type it again. */
function PasswordStep({ minutes, onConfirmed }: { minutes: number; onConfirmed: () => void }) {
  const t = useT()
  const form = useTypedForm<AccountReauthRequest>({
    defaultValues: { password: '' },
    resolver: useSchemaResolver(accountReauthRequestSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await confirmPassword(values)
        if (error) return setAuthError(form, error, t)
        onConfirmed()
      }}
    >
      <p className="text-sm">{t('account.data.passwordStep', { count: minutes })}</p>
      <TextField control={form.control} name="password" label={t('auth.password')} type="password" autoComplete="current-password" required />
      <SubmitButton label={t('account.data.continue')} loadingText={t('auth.checking')} className="w-full sm:w-auto" />
    </SuperForm>
  )
}

/** Accounts without a password sign in again, with a method the account has. */
function SignInAgainStep({ user, minutes, onSignedIn }: { user: SessionUser; minutes: number; onSignedIn: () => void }) {
  const queryClient = useQueryClient()
  const identities = useQuery(accountQueries.identities())
  const [sentTo, setSentTo] = useState<string>()
  const [error, setError] = useState<string>()
  const providers = new Set(identities.data?.map((identity) => identity.provider))
  const email = deliverable(user.email) ? user.email : undefined
  const oauth = AUTH_FEATURES.oauth.filter((provider) => providers.has(provider)) as OAuthProvider[]
  const phone = AUTH_FEATURES.phoneOtp && (providers.has('phone') || !!user.phoneNumber)
  const t = useT()

  const sendLink = useMutation({
    mutationFn: async () => {
      const { error: sendError } = await authClient.signIn.magicLink({ email: email!, callbackURL: DELETE_ACCOUNT_CALLBACK })
      if (sendError) throw sendError
    },
    onSuccess: () => setSentTo(email),
    onError: (sendError) => setError(messageOf(sendError, t)),
  })

  return (
    <div className="space-y-4">
      <p className="text-sm">{t('account.data.signInAgain', { count: minutes })}</p>
      {AUTH_FEATURES.magicLink && email && (
        sentTo ? (
          <p role="status" className="bg-accent/60 flex items-start gap-3 rounded-xl p-4 text-sm">
            <MailCheck aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
            <span>
              <Trans k="account.data.linkSent" values={{ email: <strong>{sentTo}</strong> }} />
            </span>
          </p>
        ) : (
          <Button className="w-full" disabled={sendLink.isPending} onClick={() => sendLink.mutate()}>
            {sendLink.isPending ? t('common.sending') : t('auth.magicLink.submit')}
          </Button>
        )
      )}
      {phone && (
        <div className="bg-muted/50 rounded-xl border p-4">
          <PhoneOtpForm
            onSignedIn={async () => {
              // The code started a new session on this device: the confirmation is open.
              await queryClient.invalidateQueries({ queryKey: authClient.sessionQueryKey })
              onSignedIn()
            }}
          />
        </div>
      )}
      <OAuthButtons providers={oauth} callbackURL={DELETE_ACCOUNT_CALLBACK} />
      {error && <ErrorLine>{error}</ErrorLine>}
    </div>
  )
}

/** The last step: tick the box, then delete. */
function FinalConfirmation({ onCancel, onReauthNeeded }: { onCancel: () => void; onReauthNeeded: () => void }) {
  const [understood, setUnderstood] = useState(false)
  const checkboxId = useId()
  const t = useT()
  const router = useRouter()
  const reloadSession = useReloadSession()
  const remove = useMutation({
    mutationFn: async () => {
      const { error } = await deleteAccountFn()
      if (error) throw error
    },
    onSuccess: async () => {
      // Out of the signed-in pages first: reloading /account signed out would redirect to sign-in.
      await router.navigate({ to: ACCOUNT_DELETED_PATH, replace: true })
      await reloadSession()
    },
    onError: (error) => {
      if (isStrapiError(error) && error.error.details.code === 'REAUTH_REQUIRED') onReauthNeeded()
    },
  })

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <Checkbox id={checkboxId} checked={understood} onCheckedChange={(value) => setUnderstood(value === true)} className="mt-0.5" />
        <Label htmlFor={checkboxId} className="text-sm leading-snug font-normal">
          {t('account.data.understood')}
        </Label>
      </div>
      {remove.error && <ErrorLine>{messageOf(remove.error, t)}</ErrorLine>}
      <AlertDialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={remove.isPending}>
          {t('account.data.cancel')}
        </Button>
        <Button variant="destructive" disabled={!understood || remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 aria-hidden />
          {remove.isPending ? t('account.data.deleting') : t('account.data.delete')}
        </Button>
      </AlertDialogFooter>
    </div>
  )
}
