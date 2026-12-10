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
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import { CircleCheck, MailCheck } from 'lucide-react'
import { useState } from 'react'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { authClient } from '@/lib/auth/client'

import { setAuthError } from './form-errors'
import { SentNotice } from './auth-page'

export function SignUpForm({ onSignedIn }: { onSignedIn: () => void | Promise<void> }) {
  const [confirmTo, setConfirmTo] = useState<string>()
  const form = useTypedForm<SignUpEmail>({
    defaultValues: { username: '', email: '', password: '' },
    resolver: standardSchemaResolver(signUpEmailSchema),
  })
  if (confirmTo) {
    return (
      <SentNotice icon={<MailCheck />}>
        Almost there: we sent a confirmation link to <strong className="text-foreground font-semibold">{confirmTo}</strong>. Open
        it, then sign in.
      </SentNotice>
    )
  }
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { data, error } = await authClient.signUp.email(values)
        if (error) return setAuthError(form, error)
        if (data.session) await onSignedIn()
        else setConfirmTo(values.email)
      }}
    >
      <TextField control={form.control} name="username" label="Username" autoComplete="username" required />
      <TextField control={form.control} name="email" label="Email" type="email" autoComplete="email" required />
      <TextField
        control={form.control}
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        description="At least 8 characters"
        required
      />
      <SubmitButton size="lg" className="w-full" label="Create account" loadingText="Creating…" />
    </SuperForm>
  )
}

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string>()
  const form = useTypedForm<ForgotPassword>({
    defaultValues: { email: '' },
    resolver: standardSchemaResolver(forgotPasswordSchema),
  })
  if (sentTo) {
    return (
      <SentNotice icon={<MailCheck />} onReset={() => setSentTo(undefined)} resetLabel="Use another address">
        If an account uses <strong className="text-foreground font-semibold">{sentTo}</strong>, we sent it a link to choose a new
        password.
      </SentNotice>
    )
  }
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.forgetPassword(values)
        if (error) return setAuthError(form, error)
        setSentTo(values.email)
      }}
    >
      <TextField control={form.control} name="email" label="Email" type="email" autoComplete="email" required />
      <SubmitButton size="lg" className="w-full" label="Send reset link" loadingText="Sending…" />
    </SuperForm>
  )
}

export function ResetPasswordForm({ code, onSignedIn }: { code: string; onSignedIn: () => void | Promise<void> }) {
  const form = useTypedForm<ResetPassword>({
    defaultValues: { code, password: '', passwordConfirmation: '' },
    resolver: standardSchemaResolver(resetPasswordSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.resetPassword(values)
        if (error) return setAuthError(form, error)
        await onSignedIn()
      }}
    >
      <TextField control={form.control} name="password" label="New password" type="password" autoComplete="new-password" required />
      <TextField
        control={form.control}
        name="passwordConfirmation"
        label="Repeat the new password"
        type="password"
        autoComplete="new-password"
        required
      />
      <SubmitButton size="lg" className="w-full" label="Set password" loadingText="Saving…" />
    </SuperForm>
  )
}

export function ChangePasswordForm() {
  const [done, setDone] = useState(false)
  const form = useTypedForm<ChangePassword>({
    defaultValues: { currentPassword: '', password: '', passwordConfirmation: '' },
    resolver: standardSchemaResolver(changePasswordSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        setDone(false)
        const { error } = await authClient.changePassword(values)
        if (error) return setAuthError(form, error)
        form.reset()
        setDone(true)
      }}
    >
      <TextField
        control={form.control}
        name="currentPassword"
        label="Current password"
        type="password"
        autoComplete="current-password"
        required
      />
      <TextField control={form.control} name="password" label="New password" type="password" autoComplete="new-password" required />
      <TextField
        control={form.control}
        name="passwordConfirmation"
        label="Repeat the new password"
        type="password"
        autoComplete="new-password"
        required
      />
      {done && (
        <p role="status" className="text-foreground flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden className="text-primary size-4 shrink-0" />
          Password changed. Your other devices are signed out.
        </p>
      )}
      <div className="flex justify-end pt-2">
        <SubmitButton className="w-full sm:w-auto" label="Change password" loadingText="Saving…" />
      </div>
    </SuperForm>
  )
}
