import {
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  signUpEmailSchema,
  type ChangePassword,
  type ForgotPassword,
  type ResetPassword,
  type SignUpEmail,
} from '@cms/strapi-schemas/auth'
import { CircleCheck, MailCheck } from 'lucide-react'
import { useState } from 'react'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { authClient } from '@/lib/auth/client'

import { setAuthError } from './form-errors'
import { SentNotice } from './auth-page'
import { useSchemaResolver } from '@/components/forms/resolver'
import { useT } from '@/lib/i18n/use-t'
import { Trans } from '@/lib/i18n/use-t'

export function SignUpForm({ onSignedIn }: { onSignedIn: () => void | Promise<void> }) {
  const [confirmTo, setConfirmTo] = useState<string>()
  const t = useT()
  const form = useTypedForm<SignUpEmail>({
    defaultValues: { username: '', email: '', password: '' },
    resolver: useSchemaResolver(signUpEmailSchema),
  })
  if (confirmTo) {
    return (
      <SentNotice icon={<MailCheck />}>
        <Trans k="auth.signUp.confirm" values={{ email: <strong className="text-foreground font-semibold">{confirmTo}</strong> }} />
      </SentNotice>
    )
  }
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { data, error } = await authClient.signUp.email(values)
        if (error) return setAuthError(form, error, t)
        if (data.session) await onSignedIn()
        else setConfirmTo(values.email)
      }}
    >
      <TextField control={form.control} name="username" label={t('auth.username')} autoComplete="username" required />
      <TextField control={form.control} name="email" label={t('auth.email')} type="email" autoComplete="email" required />
      <TextField
        control={form.control}
        name="password"
        label={t('auth.password')}
        type="password"
        autoComplete="new-password"
        description={t('auth.signUp.passwordHelp')}
        required
      />
      <SubmitButton size="lg" className="w-full" label={t('auth.signUp.submit')} loadingText={t('auth.signUp.creating')} />
    </SuperForm>
  )
}

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string>()
  const t = useT()
  const form = useTypedForm<ForgotPassword>({
    defaultValues: { email: '' },
    resolver: useSchemaResolver(forgotPasswordSchema),
  })
  if (sentTo) {
    return (
      <SentNotice icon={<MailCheck />} onReset={() => setSentTo(undefined)} resetLabel={t('auth.useAnotherAddress')}>
        <Trans k="auth.forgotPage.sent" values={{ email: <strong className="text-foreground font-semibold">{sentTo}</strong> }} />
      </SentNotice>
    )
  }
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.forgetPassword(values)
        if (error) return setAuthError(form, error, t)
        setSentTo(values.email)
      }}
    >
      <TextField control={form.control} name="email" label={t('auth.email')} type="email" autoComplete="email" required />
      <SubmitButton size="lg" className="w-full" label={t('auth.forgotPage.submit')} loadingText={t('common.sending')} />
    </SuperForm>
  )
}

export function ResetPasswordForm({ code, onSignedIn }: { code: string; onSignedIn: () => void | Promise<void> }) {
  const t = useT()
  const form = useTypedForm<ResetPassword>({
    defaultValues: { code, password: '', passwordConfirmation: '' },
    resolver: useSchemaResolver(resetPasswordSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.resetPassword(values)
        if (error) return setAuthError(form, error, t)
        await onSignedIn()
      }}
    >
      <TextField control={form.control} name="password" label={t('auth.resetPage.newPassword')} type="password" autoComplete="new-password" required />
      <TextField
        control={form.control}
        name="passwordConfirmation"
        label={t('auth.resetPage.repeat')}
        type="password"
        autoComplete="new-password"
        required
      />
      <SubmitButton size="lg" className="w-full" label={t('auth.resetPage.submit')} loadingText={t('common.saving')} />
    </SuperForm>
  )
}

export function ChangePasswordForm() {
  const [done, setDone] = useState(false)
  const t = useT()
  const form = useTypedForm<ChangePassword>({
    defaultValues: { currentPassword: '', password: '', passwordConfirmation: '' },
    resolver: useSchemaResolver(changePasswordSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        setDone(false)
        const { error } = await authClient.changePassword(values)
        if (error) return setAuthError(form, error, t)
        form.reset()
        setDone(true)
      }}
    >
      <TextField
        control={form.control}
        name="currentPassword"
        label={t('auth.changePassword.current')}
        type="password"
        autoComplete="current-password"
        required
      />
      <TextField control={form.control} name="password" label={t('auth.resetPage.newPassword')} type="password" autoComplete="new-password" required />
      <TextField
        control={form.control}
        name="passwordConfirmation"
        label={t('auth.resetPage.repeat')}
        type="password"
        autoComplete="new-password"
        required
      />
      {done && (
        <p role="status" className="text-foreground flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden className="text-primary size-4 shrink-0" />
          {t('auth.changePassword.done')}
        </p>
      )}
      <div className="flex justify-end pt-2">
        <SubmitButton className="w-full sm:w-auto" label={t('auth.changePassword.submit')} loadingText={t('common.saving')} />
      </div>
    </SuperForm>
  )
}
