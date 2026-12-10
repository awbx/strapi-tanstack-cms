import type { OAuthProvider } from '@cms/shared'
import {
  magicLinkSendSchema,
  phoneSendOtpSchema,
  phoneVerifySchema,
  signInEmailSchema,
  type MagicLinkSend,
  type PhoneSendOtp,
  type PhoneVerify,
  type SignInEmail,
} from '@cms/strapi-schemas/auth'
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import { Link } from '@tanstack/react-router'
import { MailCheck, MessageSquareText } from 'lucide-react'
import { useState } from 'react'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { LINK_EMAIL_CALLBACK } from '@/lib/auth/features'

import { SentNotice } from './auth-page'
import { setAuthError } from './form-errors'
import { OtpField } from './otp-field'

interface SignInProps {
  /** Called once a session exists. */
  onSignedIn: () => void | Promise<void>
}

export function PasswordSignInForm({ onSignedIn, nextUrl }: SignInProps & { nextUrl?: string }) {
  const form = useTypedForm<SignInEmail>({
    defaultValues: { email: '', password: '' },
    resolver: standardSchemaResolver(signInEmailSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.signIn.email(values)
        if (error) return setAuthError(form, error)
        await onSignedIn()
      }}
    >
      <TextField control={form.control} name="email" label="Email" type="email" autoComplete="email" required />
      <div className="space-y-2">
        <TextField control={form.control} name="password" label="Password" type="password" autoComplete="current-password" required />
        <div className="flex justify-end">
          <Link
            to="/auth/forgot-password"
            search={{ nextUrl }}
            className="text-muted-foreground hover:text-primary focus-visible:ring-ring rounded-sm text-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Forgot your password?
          </Link>
        </div>
      </div>
      <SubmitButton size="lg" className="w-full" label="Sign in" loadingText="Signing in…" />
    </SuperForm>
  )
}

export function MagicLinkForm({ callbackURL }: { callbackURL?: string }) {
  const [sentTo, setSentTo] = useState<string>()
  const form = useTypedForm<MagicLinkSend>({
    defaultValues: { email: '', callbackURL },
    resolver: standardSchemaResolver(magicLinkSendSchema),
  })
  if (sentTo) {
    return (
      <SentNotice icon={<MailCheck />} onReset={() => setSentTo(undefined)} resetLabel="Use another address">
        If <strong className="text-foreground font-semibold">{sentTo}</strong> can sign in, a link is on its way. It works once,
        for 15 minutes.
      </SentNotice>
    )
  }
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.signIn.magicLink(values)
        if (error) return setAuthError(form, error)
        setSentTo(values.email)
      }}
    >
      <TextField
        control={form.control}
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        description={callbackURL === LINK_EMAIL_CALLBACK ? undefined : 'No password needed: we email you a link that signs you in.'}
        required
      />
      <SubmitButton size="lg" className="w-full" label="Email me a sign-in link" loadingText="Sending…" />
    </SuperForm>
  )
}

/**
 * Phone number, then the code texted to it. `mode: 'link'` adds the number to
 * the signed-in account instead of signing in.
 */
export function PhoneOtpForm({ onSignedIn, mode = 'signIn' }: SignInProps & { mode?: 'signIn' | 'link' }) {
  const [phoneNumber, setPhoneNumber] = useState<string>()
  const phoneForm = useTypedForm<PhoneSendOtp>({
    defaultValues: { phoneNumber: '' },
    resolver: standardSchemaResolver(phoneSendOtpSchema),
  })
  const codeForm = useTypedForm<PhoneVerify>({
    defaultValues: { phoneNumber: '', code: '' },
    resolver: standardSchemaResolver(phoneVerifySchema),
  })

  if (!phoneNumber) {
    return (
      <SuperForm
        form={phoneForm}
        formProps={{ className: 'space-y-4' }}
        onSubmit={async (values) => {
          const { error } = await authClient.phoneNumber.sendOtp(values)
          if (error) return setAuthError(phoneForm, error)
          codeForm.reset({ phoneNumber: values.phoneNumber, code: '' })
          setPhoneNumber(values.phoneNumber)
        }}
      >
        <TextField
          control={phoneForm.control}
          name="phoneNumber"
          label="Phone number"
          type="tel"
          autoComplete="tel"
          placeholder="+212612345678"
          description="International format, starting with +"
          required
        />
        <SubmitButton size="lg" className="w-full" label="Text me a code" loadingText="Sending…" />
      </SuperForm>
    )
  }

  return (
    <SuperForm
      form={codeForm}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } =
          mode === 'link'
            ? await authClient.phoneNumber.link({ phoneNumber: values.phoneNumber, code: values.code })
            : await authClient.phoneNumber.verify(values)
        if (error) return setAuthError(codeForm, error)
        await onSignedIn()
      }}
    >
      <p className="text-muted-foreground flex items-start gap-3 text-sm">
        <MessageSquareText aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
        <span>
          We texted a 6-digit code to <span className="text-foreground font-medium tabular-nums">{phoneNumber}</span>. It is
          valid for 5 minutes.
        </span>
      </p>
      <OtpField control={codeForm.control} name="code" label="Code" />
      <SubmitButton size="lg" className="w-full" label={mode === 'link' ? 'Add number' : 'Sign in'} loadingText="Checking…" />
      <Button type="button" variant="link" className="h-auto w-full p-0 text-sm" onClick={() => setPhoneNumber(undefined)}>
        Use a different number
      </Button>
    </SuperForm>
  )
}

const PROVIDER_NAMES: Partial<Record<OAuthProvider, string>> = {
  github: 'GitHub',
  linkedin: 'LinkedIn',
  vk: 'VK',
}
export const providerName = (provider: string) =>
  PROVIDER_NAMES[provider as OAuthProvider] ?? provider.charAt(0).toUpperCase() + provider.slice(1)

/** One button per provider: a full-page redirect into the provider's sign-in. */
export function OAuthButtons({
  providers,
  callbackURL,
  mode = 'signIn',
}: {
  providers: readonly OAuthProvider[]
  callbackURL?: string
  mode?: 'signIn' | 'link'
}) {
  if (!providers.length) return null
  return (
    <div className={mode === 'link' ? 'flex flex-wrap gap-2' : 'grid gap-3'}>
      {providers.map((provider) => (
        <Button
          key={provider}
          type="button"
          variant="outline"
          size={mode === 'link' ? 'sm' : 'lg'}
          className={mode === 'link' ? undefined : 'w-full px-4'}
          onClick={() =>
            void (mode === 'link' ? authClient.linkSocial : authClient.signIn.social)({ provider, callbackURL })
          }
        >
          {mode === 'link' ? `Link ${providerName(provider)}` : `Continue with ${providerName(provider)}`}
        </Button>
      ))}
    </div>
  )
}
