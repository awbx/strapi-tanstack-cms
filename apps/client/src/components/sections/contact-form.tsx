/**
 * The contact form: the section's title and lead beside a card with the
 * fields. Validates with the schema Strapi uses (@cms/strapi-schemas/contact),
 * posts through a server function (src/lib/contact) and, once sent, replaces
 * itself with the editor's success message, which takes the focus.
 *
 * Spam defences the visitor never sees: an off-screen honeypot field, the
 * time between the form appearing and its submission, and Cloudflare
 * Turnstile when PUBLIC_TURNSTILE_SITE_KEY is set. Strapi decides.
 *
 * Component: sections.contact-form
 */
import { contactFieldsSchema, CONTACT_LIMITS } from '@cms/strapi-schemas/contact'
import { CircleCheck } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { SubmitButton } from '@/components/forms/fields/submit'
import { TextField } from '@/components/forms/fields/text'
import { TextareaField } from '@/components/forms/fields/textarea'
import { setStrapiErrors } from '@/components/forms/strapi-errors'
import { Turnstile, useTurnstileSiteKey, type TurnstileHandle } from '@/components/forms/turnstile'
import { useTypedForm } from '@/components/forms/use-typed-form'
import { SectionContainer } from '@/components/generic/section-container'
import { Text } from '@/components/generic/text'
import { Link } from '@/components/links/link'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { submitContactFn } from '@/lib/contact/server-fns'
import { GENERIC_CONTACT_ERROR, tooManyMessages, type ContactResult } from '@/lib/contact/result'
import { localizedResolver } from '@/components/forms/resolver'
import { getTranslator, type Translator } from '@/lib/i18n/translate'
import type { Resolver } from 'react-hook-form'
import type { SectionOf } from '@/lib/strapi/types'
import { useT } from '@/lib/i18n/use-t'

/** What the fields hold: consent starts unchecked, optional text fields empty. */
export interface ContactFormValues {
  name: string
  email: string
  company: string
  subject: string
  message: string
  consent: boolean
}

const EMPTY: ContactFormValues = { name: '', email: '', company: '', subject: '', message: '', consent: false }
const FIELDS = Object.keys(EMPTY) as Array<keyof ContactFormValues>

/**
 * The shared schema as the form's resolver (messages in the page's
 * language). It hands onSubmit the parsed values (trimmed, consent true),
 * typed as the fields' own shape because the field components take one type
 * for both.
 */
export const contactResolver = (t: Translator) => localizedResolver(contactFieldsSchema, t) as unknown as Resolver<ContactFormValues>

type Submit = (input: { data: Record<string, unknown> }) => Promise<ContactResult>

export function ContactForm(props: SectionOf<'sections.contact-form'> & { submit?: Submit }) {
  const { title, description, successMessage, consentLabel, privacyLinkLabel, privacyPath, submitLabel, submit = submitContactFn } = props
  const [sent, setSent] = useState(false)
  const titleId = useId()
  const honeypotId = useId()
  const honeypot = useRef<HTMLInputElement>(null)
  const startedAt = useRef(0)
  const successHeading = useRef<HTMLElement>(null)
  const turnstile = useRef<TurnstileHandle>(null)
  const [turnstileToken, setTurnstileToken] = useState<string>()
  const siteKey = useTurnstileSiteKey()
  const t = useT()

  const form = useTypedForm<ContactFormValues>({ defaultValues: EMPTY, resolver: contactResolver(t) })

  // The fill time counts from when the form can be used (hydrated), and again after "send another".
  useEffect(() => {
    if (!sent) startedAt.current = Date.now()
  }, [sent])

  useEffect(() => {
    if (sent) successHeading.current?.focus()
  }, [sent])

  async function onSubmit(values: ContactFormValues) {
    const result = await submit({
      data: {
        ...values,
        website: honeypot.current?.value ?? '',
        elapsedMs: Math.max(0, Date.now() - startedAt.current),
        // Where it was sent from, for the editors (submitting only happens in the browser).
        pagePath: window.location.pathname,
        ...(document.documentElement.lang && { pageLocale: document.documentElement.lang }),
        ...(turnstileToken && { turnstileToken }),
      },
    }).catch((): ContactResult => ({ ok: false, kind: 'error', message: GENERIC_CONTACT_ERROR }))
    // A Turnstile token works once.
    turnstile.current?.reset()
    applyContactResult(form, result, t)
    if (result.ok) {
      form.reset(EMPTY)
      setSent(true)
    }
  }

  return (
    <SectionContainer layout="compact" aria-labelledby={title ? titleId : undefined}>
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="flex flex-col gap-4">
          {title && (
            <Text variant="h2" id={titleId}>
              {title}
            </Text>
          )}
          {description && <Text variant="lead">{description}</Text>}
        </div>

        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-10">
          {sent ? (
            <div role="status" className="flex flex-col items-start gap-4 py-6">
              <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden>
                <CircleCheck className="size-6" />
              </span>
              <Text variant="h3" as="h3" ref={successHeading} tabIndex={-1} className="outline-none">
                {t('contact.sent')}
              </Text>
              <Text className="text-muted-foreground">
                {successMessage || t('contact.thanks')}
              </Text>
              <Button type="button" variant="outline" onClick={() => setSent(false)}>
                {t('contact.another')}
              </Button>
            </div>
          ) : (
            <Form {...form}>
              <form
                noValidate
                method="post"
                aria-labelledby={title ? titleId : undefined}
                className="relative grid grid-cols-1 gap-5 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void form.handleSubmit(onSubmit)(event).catch(console.error)
                }}
              >
                <TextField control={form.control} name="name" label={t('contact.name')} autoComplete="name" maxLength={CONTACT_LIMITS.name} required />
                <TextField
                  control={form.control}
                  name="email"
                  label={t('contact.email')}
                  type="email"
                  autoComplete="email"
                  maxLength={CONTACT_LIMITS.email}
                  required
                />
                <TextField control={form.control} name="company" label={t('contact.company')} autoComplete="organization" maxLength={CONTACT_LIMITS.company} />
                <TextField control={form.control} name="subject" label={t('contact.subject')} maxLength={CONTACT_LIMITS.subject} />
                <div className="sm:col-span-2">
                  <TextareaField
                    control={form.control}
                    name="message"
                    label={t('contact.message')}
                    rows={6}
                    maxLength={CONTACT_LIMITS.message}
                    description={t('contact.messageHelp', { count: CONTACT_LIMITS.messageMin })}
                    required
                  />
                </div>

                {/* Honeypot: off screen, out of the tab order and the accessibility tree. People leave it empty. */}
                <div aria-hidden="true" className="absolute -left-[10000px] top-auto size-px overflow-hidden">
                  <label htmlFor={honeypotId}>{t('forms.honeypot')}</label>
                  <input ref={honeypot} id={honeypotId} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
                </div>

                <FormField
                  control={form.control}
                  name="consent"
                  render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <div className="flex items-start gap-3">
                        <FormControl>
                          <Checkbox
                            name={field.name}
                            ref={field.ref}
                            checked={field.value}
                            onCheckedChange={(checked) => field.onChange(checked === true)}
                            onBlur={field.onBlur}
                            aria-required
                            className="mt-0.5 size-5"
                          />
                        </FormControl>
                        <div className="flex flex-col items-start gap-1 text-sm leading-6">
                          <FormLabel className="block font-normal leading-6">
                            {consentLabel || t('contact.consent')}
                            <span className="text-destructive" aria-hidden>
                              {' '}
                              *
                            </span>
                          </FormLabel>
                          {privacyPath && (
                            <Link url={privacyPath} newTab={false} text={privacyLinkLabel || t('contact.privacy')} className="text-sm" />
                          )}
                        </div>
                      </div>
                      <FormMessage className="pl-8" />
                    </FormItem>
                  )}
                />

                {siteKey && (
                  <div className="sm:col-span-2">
                    <Turnstile ref={turnstile} siteKey={siteKey} onToken={setTurnstileToken} />
                  </div>
                )}

                {form.formState.errors.root?.message && (
                  <p
                    role="alert"
                    className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:col-span-2"
                  >
                    {t.message(form.formState.errors.root.message)}
                  </p>
                )}

                <div className="sm:col-span-2">
                  <SubmitButton size="lg" className="w-full sm:w-auto" label={submitLabel || t('contact.send')} loadingText={t('common.sending')} />
                </div>
              </form>
            </Form>
          )}
        </div>
      </div>
    </SectionContainer>
  )
}

/**
 * Puts the server's answer on the form: Strapi's field errors on their fields
 * (the first one focused), anything else (rate limit, other failures, errors
 * for fields the form does not show) as the form's alert.
 */
export function applyContactResult(
  form: Pick<ReturnType<typeof useTypedForm<ContactFormValues>>, 'setError' | 'getValues' | 'setFocus' | 'clearErrors'>,
  result: ContactResult,
  t: Translator = getTranslator('en'),
) {
  form.clearErrors('root')
  if (result.ok) return
  // The server's sentences are English: the page's own words for these two.
  if (result.kind === 'rate-limited') {
    form.setError('root', { type: result.kind, message: tooManyMessages(result.retryAfter, t) })
    return
  }
  if (result.kind !== 'validation') {
    form.setError('root', { type: result.kind, message: t('contact.error') })
    return
  }
  setStrapiErrors(form as never, { error: { message: result.message, details: { errors: result.fieldErrors } } }, t('contact.error'))
  const first = FIELDS.find((name) => result.fieldErrors.some((error) => error.path[0] === name))
  if (first) form.setFocus(first)
}
