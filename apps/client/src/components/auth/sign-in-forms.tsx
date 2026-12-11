import { isOidcProvider, type OAuthProvider } from '@cms/shared'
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
import { Link } from '@tanstack/react-router'
import { MailCheck, MessageSquareText } from 'lucide-react'
import { useState } from 'react'

import { PhoneField } from '@/components/forms/fields/phone'
import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'
import { LINK_EMAIL_CALLBACK } from '@/lib/auth/features'
import { cn } from '@/lib/utils'

import { SentNotice } from './auth-page'
import { setAuthError } from './form-errors'
import { OtpField } from './otp-field'
import { PROVIDER_BUTTON_CLASSES, ProviderLogo } from './provider-logos'
import { useSchemaResolver } from '@/components/forms/resolver'
import { useT } from '@/lib/i18n/use-t'
import { Trans } from '@/lib/i18n/use-t'

interface SignInProps {
  /** Called once a session exists. */
  onSignedIn: () => void | Promise<void>
}

export function PasswordSignInForm({ onSignedIn, nextUrl }: SignInProps & { nextUrl?: string }) {
  const t = useT()
  const form = useTypedForm<SignInEmail>({
    defaultValues: { email: '', password: '' },
    resolver: useSchemaResolver(signInEmailSchema),
  })
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.signIn.email(values)
        if (error) return setAuthError(form, error, t)
        await onSignedIn()
      }}
    >
      <TextField control={form.control} name="email" label={t('auth.email')} type="email" autoComplete="email" required />
      <div className="space-y-2">
        <TextField control={form.control} name="password" label={t('auth.password')} type="password" autoComplete="current-password" required />
        <div className="flex justify-end">
          <Link
            to="/auth/forgot-password"
            search={{ nextUrl }}
            className="text-muted-foreground hover:text-primary focus-visible:ring-ring rounded-sm text-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {t('auth.forgot')}
          </Link>
        </div>
      </div>
      <SubmitButton size="lg" className="w-full" label={t('auth.signIn')} loadingText={t('auth.signingIn')} />
    </SuperForm>
  )
}

export function MagicLinkForm({ callbackURL }: { callbackURL?: string }) {
  const [sentTo, setSentTo] = useState<string>()
  const t = useT()
  const form = useTypedForm<MagicLinkSend>({
    // From the account page: a link that adds the address to this account only.
    defaultValues: { email: '', callbackURL, ...(callbackURL === LINK_EMAIL_CALLBACK && { purpose: 'link' as const }) },
    resolver: useSchemaResolver(magicLinkSendSchema),
  })
  if (sentTo) {
    return (
      <SentNotice icon={<MailCheck />} onReset={() => setSentTo(undefined)} resetLabel={t('auth.useAnotherAddress')}>
        <Trans k="auth.magicLink.sent" values={{ email: <strong className="text-foreground font-semibold">{sentTo}</strong> }} />
      </SentNotice>
    )
  }
  return (
    <SuperForm
      form={form}
      formProps={{ className: 'space-y-4' }}
      onSubmit={async (values) => {
        const { error } = await authClient.signIn.magicLink(values)
        if (error) return setAuthError(form, error, t)
        setSentTo(values.email)
      }}
    >
      <TextField
        control={form.control}
        name="email"
        label={t('auth.email')}
        type="email"
        autoComplete="email"
        description={callbackURL === LINK_EMAIL_CALLBACK ? undefined : t('auth.magicLink.help')}
        required
      />
      <SubmitButton size="lg" className="w-full" label={t('auth.magicLink.submit')} loadingText={t('common.sending')} />
    </SuperForm>
  )
}

/**
 * Phone number, then the code texted to it. `mode: 'link'` adds the number to
 * the signed-in account instead of signing in.
 */
export function PhoneOtpForm({ onSignedIn, mode = 'signIn' }: SignInProps & { mode?: 'signIn' | 'link' }) {
  const [phoneNumber, setPhoneNumber] = useState<string>()
  const t = useT()
  const phoneForm = useTypedForm<PhoneSendOtp>({
    defaultValues: { phoneNumber: '' },
    resolver: useSchemaResolver(phoneSendOtpSchema),
  })
  const codeForm = useTypedForm<PhoneVerify>({
    defaultValues: { phoneNumber: '', code: '' },
    resolver: useSchemaResolver(phoneVerifySchema),
  })

  if (!phoneNumber) {
    return (
      <SuperForm
        form={phoneForm}
        formProps={{ className: 'space-y-4' }}
        onSubmit={async (values) => {
          const { error } = await authClient.phoneNumber.sendOtp(values)
          if (error) return setAuthError(phoneForm, error, t)
          codeForm.reset({ phoneNumber: values.phoneNumber, code: '' })
          setPhoneNumber(values.phoneNumber)
        }}
      >
        <PhoneField
          control={phoneForm.control}
          name="phoneNumber"
          label={t('auth.phone')}
          description={t('auth.phoneOtp.help')}
          required
        />
        <SubmitButton size="lg" className="w-full" label={t('auth.phoneOtp.submit')} loadingText={t('common.sending')} />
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
        if (error) return setAuthError(codeForm, error, t)
        await onSignedIn()
      }}
    >
      <p className="text-muted-foreground flex items-start gap-3 text-sm">
        <MessageSquareText aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
        <span>
          <Trans k="auth.phoneOtp.sent" values={{ phone: <span className="text-foreground font-medium tabular-nums">{phoneNumber}</span> }} />
        </span>
      </p>
      <OtpField control={codeForm.control} name="code" label={t('auth.code')} />
      <SubmitButton size="lg" className="w-full" label={mode === 'link' ? t('auth.phoneOtp.add') : t('auth.signIn')} loadingText={t('auth.checking')} />
      <Button type="button" variant="link" className="h-auto w-full p-0 text-sm" onClick={() => setPhoneNumber(undefined)}>
        {t('auth.useAnotherNumber')}
      </Button>
    </SuperForm>
  )
}

const PROVIDER_NAMES: Partial<Record<OAuthProvider, string>> = {
  github: 'GitHub',
  linkedin: 'LinkedIn',
  oidc: 'SSO',
  vk: 'VK',
}
export const providerName = (provider: string) =>
  PROVIDER_NAMES[provider as OAuthProvider] ?? provider.charAt(0).toUpperCase() + provider.slice(1)

/**
 * One button per provider: a full-page redirect into the provider's sign-in.
 * Linking an OpenID Connect provider is a same-site form POST (the relay
 * refuses cross-site ones): it changes the account, so no GET does it.
 */
export function OAuthButtons({
  providers,
  callbackURL,
  mode = 'signIn',
}: {
  providers: readonly OAuthProvider[]
  callbackURL?: string
  mode?: 'signIn' | 'link'
}) {
  const t = useT()
  if (!providers.length) return null
  const label = (provider: OAuthProvider) =>
    mode === 'link' ? t('auth.oauth.link', { provider: providerName(provider) }) : t('auth.oauth.continue', { provider: providerName(provider) })
  const buttonProps = (provider: OAuthProvider) => ({
    variant: 'outline' as const,
    size: mode === 'link' ? ('sm' as const) : ('lg' as const),
    className: cn(mode === 'link' ? undefined : 'w-full gap-3 px-4', PROVIDER_BUTTON_CLASSES[provider]),
  })
  return (
    <div className={mode === 'link' ? 'flex flex-wrap gap-2' : 'grid gap-3'}>
      {providers.map((provider) =>
        mode === 'link' && isOidcProvider(provider) ? (
          <form key={provider} method="post" action={`/auth/social/${provider}`}>
            <input type="hidden" name="intent" value="link" />
            {callbackURL && <input type="hidden" name="nextUrl" value={callbackURL} />}
            <Button type="submit" {...buttonProps(provider)}>
              <ProviderLogo provider={provider} className="size-4" />
              {label(provider)}
            </Button>
          </form>
        ) : (
          <Button
            key={provider}
            type="button"
            {...buttonProps(provider)}
            onClick={() =>
              void (mode === 'link' ? authClient.linkSocial : authClient.signIn.social)({ provider, callbackURL })
            }
          >
            <ProviderLogo provider={provider} className={mode === 'link' ? 'size-4' : 'size-5'} />
            {label(provider)}
          </Button>
        ),
      )}
    </div>
  )
}
