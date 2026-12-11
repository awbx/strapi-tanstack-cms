/**
 * The newsletter sign-up form, shared by the `newsletter-signup` section, the
 * lead form section and the footer. One email field, validated with the
 * schema Strapi uses (@cms/strapi-schemas/newsletter), posted with the typed
 * `$api` mutation (POST /api/newsletter/subscribe through the BFF proxy).
 *
 * Strapi answers the same to every accepted address (it emails a
 * confirmation link, or nothing when the address is already subscribed), so
 * the form only ever says "check your inbox". The answer replaces the form in
 * a polite live region and takes the focus; errors go in an alert.
 *
 * Spam defences, as on the contact form: an off-screen honeypot, the time
 * from the form appearing to its submission, and Turnstile when configured.
 * Everything that changes after a submission happens in the browser, so the
 * page's HTML stays the same for every visitor (page cache).
 */
import { NEWSLETTER_LIMITS, newsletterFieldsSchema } from '@cms/strapi-schemas/newsletter'
import { CircleCheck } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Resolver } from 'react-hook-form'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { setStrapiErrors } from '@/components/forms/strapi-errors'
import { Turnstile, useTurnstileSiteKey, type TurnstileHandle } from '@/components/forms/turnstile'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { Form } from '@/components/ui/form'
import { $api } from '@/lib/api'
import { useLocale } from '@/lib/i18n/queries'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'
import { useSchemaResolver } from '@/components/forms/resolver'

export interface NewsletterFormValues {
  email: string
}

const EMPTY: NewsletterFormValues = { email: '' }


export type NewsletterSubmit = (body: {
  email: string
  locale?: string
  source: 'footer' | 'section'
  consentText?: string
  website: string
  elapsedMs: number
  turnstileToken?: string
}) => Promise<unknown>

/** The real submission: the typed mutation. Tests pass their own `submit`. */
function useSubscribe(): NewsletterSubmit {
  const mutation = $api.useMutation('post', '/newsletter/subscribe')
  return (body) => mutation.mutateAsync({ body })
}

export interface NewsletterFormProps {
  source: 'footer' | 'section'
  /** The button's text (editor's), else "Subscribe". */
  buttonLabel?: string | null
  /** Shown once sent (editor's), else the default "check your inbox". */
  successText?: string | null
  /** `footer`: on the dark footer band. */
  tone?: 'default' | 'footer'
  /** Labels the form (the section's or footer's title id). */
  labelledBy?: string
  className?: string
  submit?: NewsletterSubmit
}

export function NewsletterForm({ submit: submitOverride, ...props }: NewsletterFormProps) {
  const subscribe = useSubscribe()
  return <NewsletterFormView {...props} submit={submitOverride ?? subscribe} />
}

function NewsletterFormView({
  source,
  buttonLabel,
  successText,
  tone = 'default',
  labelledBy,
  className,
  submit,
}: NewsletterFormProps & { submit: NewsletterSubmit }) {
  const { locale } = useLocale()
  const t = useT()
  const [sent, setSent] = useState(false)
  const honeypotId = useId()
  const honeypot = useRef<HTMLInputElement>(null)
  const startedAt = useRef(0)
  const status = useRef<HTMLParagraphElement>(null)
  const turnstile = useRef<TurnstileHandle>(null)
  const [turnstileToken, setTurnstileToken] = useState<string>()
  const siteKey = useTurnstileSiteKey()
  const resolver = useSchemaResolver(newsletterFieldsSchema) as unknown as Resolver<NewsletterFormValues>
  const form = useTypedForm<NewsletterFormValues>({ defaultValues: EMPTY, resolver })
  const footer = tone === 'footer'

  // The fill time counts from when the form can be used (hydrated).
  useEffect(() => {
    if (!sent) startedAt.current = Date.now()
  }, [sent])

  useEffect(() => {
    if (sent) status.current?.focus()
  }, [sent])

  async function onSubmit(values: NewsletterFormValues) {
    form.clearErrors('root')
    try {
      await submit({
        email: values.email,
        ...(locale && { locale }),
        source,
        consentText: t('newsletter.consent'),
        website: honeypot.current?.value ?? '',
        elapsedMs: Math.max(0, Date.now() - startedAt.current),
        ...(turnstileToken && { turnstileToken }),
      })
      form.reset(EMPTY)
      setSent(true)
    } catch (error) {
      setStrapiErrors(form, error, t('newsletter.error'))
    } finally {
      // A Turnstile token works once.
      turnstile.current?.reset()
    }
  }

  if (sent) {
    return (
      <div role="status" className={cn('flex items-start gap-3', className)}>
        <CircleCheck className={cn('mt-0.5 size-5 shrink-0', footer ? 'text-secondary-foreground' : 'text-primary')} aria-hidden />
        <p ref={status} tabIndex={-1} className={cn('text-sm leading-6 outline-none', footer && 'text-secondary-foreground/85')}>
          {successText || t('newsletter.success')}
        </p>
      </div>
    )
  }

  return (
    <Form {...form}>
      <form
        noValidate
        method="post"
        aria-labelledby={labelledBy}
        className={cn('relative flex w-full flex-col gap-3', className)}
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit(onSubmit)(event).catch(console.error)
        }}
      >
        <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-start', footer && '[&_label]:text-secondary-foreground/85')}>
          <div className="flex-1">
            <TextField
              control={form.control}
              name="email"
              label={t('newsletter.emailLabel')}
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={t('newsletter.emailPlaceholder')}
              maxLength={NEWSLETTER_LIMITS.email}
              required
              className={cn(footer && 'border-secondary-foreground/25 bg-secondary-foreground/5 text-secondary-foreground placeholder:text-secondary-foreground/50')}
            />
          </div>
          <SubmitButton
            // On the band: a light button in both themes (outline's background is the page's, near black in dark).
            className={cn('h-11 px-6 sm:mt-[1.375rem]', footer && 'border-transparent bg-secondary-foreground text-secondary hover:bg-secondary-foreground/90 hover:text-secondary')}
            variant={footer ? 'outline' : 'default'}
            label={buttonLabel || t('newsletter.subscribe')}
            loadingText={t('newsletter.subscribing')}
          />
        </div>

        {/* Honeypot: off screen, out of the tab order and the accessibility tree. */}
        <div aria-hidden="true" className="absolute -left-[10000px] top-auto size-px overflow-hidden">
          <label htmlFor={honeypotId}>{t('forms.honeypot')}</label>
          <input ref={honeypot} id={honeypotId} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>

        {siteKey && <Turnstile ref={turnstile} siteKey={siteKey} onToken={setTurnstileToken} />}

        <p className={cn('text-xs leading-5', footer ? 'text-secondary-foreground/60' : 'text-muted-foreground')}>{t('newsletter.consent')}</p>

        {form.formState.errors.root?.message && (
          <p
            role="alert"
            className={cn(
              'rounded-lg border px-4 py-3 text-sm',
              footer ? 'border-secondary-foreground/30 text-secondary-foreground' : 'border-destructive/30 bg-destructive/5 text-destructive',
            )}
          >
            {t.message(form.formState.errors.root.message)}
          </p>
        )}
      </form>
    </Form>
  )
}
