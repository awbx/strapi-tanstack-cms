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
import { useState } from 'react'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'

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
      <TextField control={form.control} name="password" label="Password" type="password" autoComplete="current-password" required />
      <div className="flex items-center justify-between">
        <Link to="/auth/forgot-password" search={{ nextUrl }} className="text-muted-foreground text-sm underline-offset-4 hover:underline">
          Forgot your password?
        </Link>
        <SubmitButton label="Sign in" loadingText="Signing in…" />
      </div>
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
      <div className="space-y-3 text-sm" role="status">
        <p>
          If <strong>{sentTo}</strong> can sign in, a link is on its way. It works once, for 15 minutes.
        </p>
        <Button variant="link" className="px-0" onClick={() => setSentTo(undefined)}>
          Use another address
        </Button>
      </div>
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
      <TextField control={form.control} name="email" label="Email" type="email" autoComplete="email" required />
      <SubmitButton className="w-full" label="Email me a sign-in link" loadingText="Sending…" />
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
        <SubmitButton className="w-full" label="Text me a code" loadingText="Sending…" />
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
      <p className="text-muted-foreground text-sm">We texted a 6-digit code to {phoneNumber}. It is valid for 5 minutes.</p>
      <OtpField control={codeForm.control} name="code" label="Code" />
      <div className="flex items-center justify-between">
        <Button type="button" variant="link" className="px-0" onClick={() => setPhoneNumber(undefined)}>
          Change number
        </Button>
        <SubmitButton label={mode === 'link' ? 'Add number' : 'Sign in'} loadingText="Checking…" />
      </div>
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
    <div className="grid gap-2">
      {providers.map((provider) => (
        <Button
          key={provider}
          type="button"
          variant="outline"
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
