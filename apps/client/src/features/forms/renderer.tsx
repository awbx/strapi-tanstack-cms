/**
 * The site's renderer of a form-builder form (packages/forms/SPEC.md): the
 * public API's resolved form as fields (react-hook-form), steps with a
 * progress indicator and per-step validation, conditions, calculations and
 * piping live (the server's own engine, @cms/forms), prefill (URL, profile),
 * the draft kept in the browser (resume after a reload, cleared once sent),
 * spam defences (honeypot, fill time, Turnstile) and the success action.
 *
 * Used by the form's page, the `sections.form` block and the embed.
 */
import { stepsOf, validateSubmission, type FieldError, type UISchemaElement } from '@cms/forms'
import type { SuccessAction } from '@cms/strapi-schemas/forms'
import { CircleCheck, Lock } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'

import { Turnstile, useTurnstileSiteKey, type TurnstileHandle } from '@/components/forms/turnstile'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { startForm, submitForm, FormApiError, type SiteForm, type UploadTicket, type UploadedFile } from './api'
import { controlId, FormRuntimeContext, type FormRuntime } from './context'
import { Elements } from './elements'
import {
  clearDraft,
  defaultValues,
  errorMap,
  hasAnswers,
  liveForm,
  loadDraft,
  prefillValues,
  saveDraft,
  stepOf,
  withoutSecrets,
  type Answers,
  type Profile,
} from './model'

export type Availability = SiteForm['availability']

export interface FormRendererProps {
  site: SiteForm
  /** The secret of an unlisted form's link. */
  token?: string
  /** What a signed-in visitor's profile prefills. */
  profile?: Profile
  /** The page the answers are sent from (`sourcePage`); default: the current path. */
  sourcePage?: string
  /** Heading level of the step titles and the success message (the page's h1 is the form's title). */
  headingLevel?: 2 | 3
  /** After a successful submission (the embed tells its parent page). */
  onSubmitted?: (success: SuccessAction, id: string) => void
  /** A step was shown (Next, Back, or a jump to the first step with an error). */
  onStepChange?: (step: number) => void
  /** Follows a `redirect` success action (default: this window; the embed: the top page). */
  onRedirect?: (url: string) => void
  className?: string
}

export function FormRenderer(props: FormRendererProps) {
  const { site } = props
  const [override, setOverride] = useState<Availability | null>(null)
  const availability = override ?? site.availability
  if (availability !== 'open') return <ClosedNotice site={site} availability={availability} headingLevel={props.headingLevel ?? 2} />
  return <OpenForm {...props} onClosed={setOverride} />
}

/** Shown instead of the form: closed, full or not open yet, with the form's closed message. */
export function ClosedNotice({ site, availability, headingLevel = 2 }: { site: SiteForm; availability: Availability; headingLevel?: 2 | 3 }) {
  const t = useT()
  const Heading = `h${headingLevel}` as 'h2' | 'h3'
  const title = availability === 'full' ? t('formBuilder.fullTitle') : availability === 'scheduled' ? t('formBuilder.scheduledTitle') : t('formBuilder.closedTitle')
  return (
    <div role="status" className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-muted/40 p-6 sm:p-8" data-form-state={availability}>
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden>
        <Lock className="size-5" />
      </span>
      <Heading className="text-xl font-semibold">{title}</Heading>
      {site.closedMessage && <p className="whitespace-pre-line text-muted-foreground">{site.closedMessage}</p>}
      {availability === 'scheduled' && site.opensAt && <p className="text-muted-foreground">{t('formBuilder.opensOn', { date: t.dateTime(site.opensAt) })}</p>}
    </div>
  )
}

type Sent = { success: SuccessAction }

function OpenForm({ site, token, profile, sourcePage, headingLevel = 2, onSubmitted, onStepChange, onRedirect, onClosed, className }: FormRendererProps & { onClosed: (availability: Availability) => void }) {
  const t = useT()
  const { form, slug } = site
  const idPrefix = `f${useId().replace(/[^A-Za-z0-9]/g, '')}`
  const methods = useForm<Answers>({ defaultValues: defaultValues(form), shouldUnregister: false })
  const values = useWatch({ control: methods.control }) as Answers
  const valuesKey = JSON.stringify(values)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const live = useMemo(() => liveForm(form, values), [form, valuesKey])

  const steps = useMemo(() => (form.uischema.type === 'Categorization' ? stepsOf(form.uischema) : []), [form.uischema])
  const multiStep = steps.length > 0
  const [step, setStep] = useState(() => live.state.steps[0] ?? 0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const attempted = useRef<'step' | 'all' | null>(null)
  const [rootError, setRootError] = useState<string>()
  const [files, setFiles] = useState<FormRuntime['files']>({})
  const uploads = useRef(new Set<string>())
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<Sent | null>(null)
  const [restored, setRestored] = useState(false)
  /** Hydrated, draft and prefill applied (tests wait for it: what is typed earlier is replaced). */
  const [ready, setReady] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState<string>()
  const turnstile = useRef<TurnstileHandle>(null)
  const siteKey = useTurnstileSiteKey()
  const honeypot = useRef<HTMLInputElement>(null)
  const startedAt = useRef(0)
  const started = useRef(false)
  /** The start call and its upload ticket (uploads wait for it). */
  const ticket = useRef<Promise<UploadTicket | null> | null>(null)
  const loaded = useRef(false)
  const stepHeading = useRef<HTMLHeadingElement>(null)
  const successHeading = useRef<HTMLHeadingElement>(null)
  const errorSummary = useRef<HTMLDivElement>(null)

  // In the browser: the draft (resume), then prefill (URL, profile) where nothing was answered.
  useEffect(() => {
    startedAt.current = Date.now()
    const draft = form.settings.resume ? loadDraft(slug, site.version) : null
    const base = draft ? { ...defaultValues(form), ...draft.values } : defaultValues(form)
    const prefill = prefillValues(form, new URLSearchParams(window.location.search), profile ?? {})
    const merged: Answers = { ...base }
    for (const [name, value] of Object.entries(prefill)) if (merged[name] === undefined || merged[name] === '') merged[name] = value
    if (draft || Object.keys(prefill).length) methods.reset(merged)
    if (draft) {
      setFiles(draft.files)
      if (multiStep && draft.step >= 0 && draft.step < steps.length) setStep(draft.step)
      setRestored(true)
    }
    loaded.current = true
    setReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, site.version])

  // The draft follows the answers (passwords never stored).
  useEffect(() => {
    if (!loaded.current || !form.settings.resume || sent) return
    const timer = setTimeout(() => {
      if (hasAnswers(values)) saveDraft(slug, site.version, { values: withoutSecrets(form, values), step, files, savedAt: Date.now() })
    }, 400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valuesKey, step, files, sent])

  const validate = useCallback(
    (scope: 'step' | 'all') => {
      const result = validateSubmission(form, methods.getValues(), scope === 'step' && multiStep ? { step } : {})
      return result
    },
    [form, methods, multiStep, step],
  )

  // Once "Next" or "Send" was pressed, errors follow the answers.
  useEffect(() => {
    if (!attempted.current) return
    setErrors(errorMap(form.schema, validate(attempted.current).errors))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valuesKey])

  /** The first interaction counts a started fill; its answer is the upload ticket. */
  const markStarted = () => {
    if (started.current) return
    started.current = true
    ticket.current = startForm(slug, token)
  }

  /** The upload ticket: from the start call, asked again when missing, about to expire, or refused (`fresh`). */
  const uploadTicket = async (fresh = false) => {
    markStarted()
    let current = await ticket.current
    if (fresh || !current || current.expiresAt - Date.now() < 60_000) {
      ticket.current = startForm(slug, token)
      current = await ticket.current
    }
    return current?.uploadToken
  }

  /** Focus the first field with an error (in the page's order), after the errors render. */
  const focusFirstError = () =>
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>(`[data-form-root="${idPrefix}"] [data-field-error]`)
      const target = first?.dataset.fieldError
      if (!target) return errorSummary.current?.focus()
      const element = document.getElementById(controlId(idPrefix, target))
      element ? element.focus() : errorSummary.current?.focus()
    })

  const showErrors = (list: FieldError[], scope: 'step' | 'all') => {
    attempted.current = scope
    const map = errorMap(form.schema, list)
    setErrors(map)
    if (map['']) setRootError(map[''])
    // A multi-step form shows the first step with an error.
    if (multiStep) {
      const targets = Object.keys(map).filter(Boolean)
      const stepsWithErrors = targets.map((target) => stepOf(form, live.state, target)).filter((index): index is number => index !== undefined)
      const first = live.state.steps.find((index) => stepsWithErrors.includes(index))
      if (first !== undefined && first !== step) {
        setStep(first)
        onStepChange?.(first)
      }
    }
    focusFirstError()
  }

  const path = live.state.steps
  const position = Math.max(0, path.indexOf(step))
  const isLast = !multiStep || position === path.length - 1 || !path.includes(step)

  const goTo = (index: number) => {
    setStep(index)
    onStepChange?.(index)
    setErrors({})
    attempted.current = null
    requestAnimationFrame(() => stepHeading.current?.focus())
  }

  const next = () => {
    markStarted()
    setRootError(undefined)
    const result = validate('step')
    if (result.errors.length) return showErrors(result.errors, 'step')
    const following = path[position + 1]
    if (following !== undefined) goTo(following)
  }

  const back = () => {
    const previous = path[position - 1]
    if (previous !== undefined) goTo(previous)
  }

  const reset = () => {
    clearDraft(slug, site.version)
    methods.reset(defaultValues(form))
    setFiles({})
    setErrors({})
    setRootError(undefined)
    attempted.current = null
    setRestored(false)
    setStep(steps.length ? (liveForm(form, defaultValues(form)).state.steps[0] ?? 0) : 0)
    startedAt.current = Date.now()
  }

  async function submit() {
    markStarted()
    setRootError(undefined)
    if (uploads.current.size > 0) return setRootError(t('formBuilder.uploadsPending'))
    const result = validate('all')
    if (!result.ok) return showErrors(result.errors, 'all')
    setSending(true)
    try {
      const response = await submitForm(slug, {
        answers: result.data,
        locale: form.locale,
        version: site.version,
        ...(token && { token }),
        website: honeypot.current?.value ?? '',
        elapsedMs: Math.max(0, Date.now() - startedAt.current),
        sourcePage: sourcePage ?? window.location.pathname,
        ...(turnstileToken && { turnstileToken }),
      })
      clearDraft(slug, site.version)
      attempted.current = null
      setErrors({})
      setSent({ success: response.success })
      onSubmitted?.(response.success, response.id)
      if (response.success.type === 'redirect') {
        const url = response.success.url
        if (/^(https?:\/\/|\/(?!\/))/.test(url)) (onRedirect ?? ((target: string) => window.location.assign(target)))(url)
      }
      requestAnimationFrame(() => successHeading.current?.focus())
    } catch (error) {
      const failure = error instanceof FormApiError ? error : new FormApiError('', 0, 'UNKNOWN')
      turnstile.current?.reset()
      if (failure.code === 'FULL' || failure.code === 'CLOSED' || failure.code === 'SCHEDULED') {
        clearDraft(slug, site.version)
        onClosed(failure.code === 'FULL' ? 'full' : failure.code === 'SCHEDULED' ? 'scheduled' : 'closed')
      } else if (failure.code === 'VALIDATION' && failure.errors.length) {
        showErrors(failure.errors.map((issue) => ({ ...issue, keyword: 'server', name: 'ValidationError' as const })), 'all')
      } else if (failure.code === 'RATE_LIMITED') {
        setRootError(t('formBuilder.rateLimited', { count: Math.max(1, Math.ceil((failure.retryAfter ?? 60) / 60)) }))
      } else if (failure.code === 'DUPLICATE') {
        setRootError(t('formBuilder.duplicate'))
      } else if (failure.code === 'CAPTCHA') {
        setRootError(t('formBuilder.captcha'))
      } else if (failure.code === 'NETWORK') {
        setRootError(t('formBuilder.network'))
      } else {
        setRootError(t('formBuilder.sendError'))
      }
    } finally {
      setSending(false)
    }
  }

  const runtime: FormRuntime = {
    slug,
    form,
    token,
    idPrefix,
    live,
    errors,
    files,
    uploadTicket,
    rememberFile: (file: UploadedFile) => setFiles((current) => ({ ...current, [file.ref]: { name: file.name, size: file.size, type: file.type } })),
    setUploading: (key, busy) => {
      if (busy) uploads.current.add(key)
      else uploads.current.delete(key)
    },
    limits: site.files,
    headingShift: headingLevel - 2 + (multiStep ? 1 : 0),
    captcha: site.spam.turnstile && siteKey ? <Turnstile ref={turnstile} siteKey={siteKey} onToken={setTurnstileToken} /> : undefined,
  }
  const hasCaptchaElement = useMemo(() => JSON.stringify(form.uischema).includes('"widget":"captcha"'), [form.uischema])

  if (sent) return <Success success={sent.success} headingRef={successHeading} headingLevel={headingLevel} onAnother={() => { reset(); setSent(null) }} />

  const Heading = `h${headingLevel}` as 'h2' | 'h3'
  const current = steps[step]
  const errorCount = Object.keys(errors).filter(Boolean).length
  const rootChildren: readonly UISchemaElement[] = multiStep ? ((current?.elements ?? []) as UISchemaElement[]) : [form.uischema]

  return (
    <FormRuntimeContext.Provider value={runtime}>
      <FormProvider {...methods}>
        <form
          noValidate
          method="post"
          lang={form.locale}
          data-form-root={idPrefix}
          data-form-slug={slug}
          data-ready={ready || undefined}
          className={cn('relative flex flex-col gap-8', className)}
          onFocusCapture={markStarted}
          onSubmit={(event) => {
            event.preventDefault()
            if (isLast) void submit()
            else next()
          }}
        >
          {restored && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm" role="status">
              <span>{t('formBuilder.restored')}</span>
              <Button type="button" variant="outline" size="sm" onClick={reset}>
                {t('formBuilder.startOver')}
              </Button>
            </div>
          )}

          {multiStep && <Progress steps={steps} path={path} step={step} mode={form.settings.progress} />}

          {multiStep && current && (
            <Heading ref={stepHeading} tabIndex={-1} className="text-2xl font-semibold outline-none">
              {typeof current.label === 'string' ? current.label : ''}
            </Heading>
          )}

          {(errorCount > 0 || rootError) && (
            <div ref={errorSummary} tabIndex={-1} role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive outline-none">
              {rootError ?? t('formBuilder.checkAnswers', { count: errorCount })}
            </div>
          )}

          <Elements elements={rootChildren} scope={{ data: live.data, prefix: '', fieldPrefix: '', container: form.schema, enabled: true }} />

          {/* Honeypot: off screen, out of the tab order and the accessibility tree. People leave it empty. */}
          <div aria-hidden="true" className="absolute -left-[10000px] top-auto size-px overflow-hidden">
            <label htmlFor={`${idPrefix}-website`}>{t('forms.honeypot')}</label>
            <input ref={honeypot} id={`${idPrefix}-website`} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
          </div>

          {isLast && runtime.captcha && !hasCaptchaElement && runtime.captcha}

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-6">
            {multiStep && position > 0 && (
              <Button type="button" variant="outline" size="lg" onClick={back}>
                {form.settings.previousLabel}
              </Button>
            )}
            <Button type="submit" size="lg" disabled={sending} className="min-w-32">
              {sending ? t('formBuilder.sending') : isLast ? form.settings.submitLabel : form.settings.nextLabel}
            </Button>
          </div>
        </form>
      </FormProvider>
    </FormRuntimeContext.Provider>
  )
}

function Progress({ steps, path, step, mode }: { steps: ReturnType<typeof stepsOf>; path: number[]; step: number; mode: 'steps' | 'bar' | 'none' }) {
  const t = useT()
  const position = Math.max(0, path.indexOf(step))
  const total = Math.max(path.length, 1)
  const label = typeof steps[step]?.label === 'string' ? (steps[step]!.label as string) : ''
  const status = t('formBuilder.stepOf', { current: position + 1, total, label })
  if (mode === 'none') return <p className="sr-only">{status}</p>
  const percent = Math.round(((position + 1) / total) * 100)
  if (mode === 'bar') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted-foreground">{status}</p>
        <div role="progressbar" aria-label={t('formBuilder.steps')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={t('formBuilder.progress', { percent })} className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      </div>
    )
  }
  return (
    <nav aria-label={t('formBuilder.steps')} className="flex flex-col gap-3">
      <p className="text-sm font-medium text-muted-foreground sm:sr-only">{status}</p>
      <ol className="hidden gap-2 sm:flex">
        {path.map((index, order) => {
          const done = order < position
          const active = index === step
          const stepLabel = typeof steps[index]?.label === 'string' ? (steps[index]!.label as string) : ''
          return (
            <li key={index} aria-current={active ? 'step' : undefined} className="flex flex-1 flex-col gap-2">
              <span className={cn('h-1.5 rounded-full', done || active ? 'bg-primary' : 'bg-muted')} aria-hidden />
              <span className={cn('text-xs', active ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
                <span className="tabular-nums">{order + 1}.</span> {stepLabel}
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Success({ success, headingRef, headingLevel, onAnother }: { success: SuccessAction; headingRef: React.RefObject<HTMLHeadingElement | null>; headingLevel: 2 | 3; onAnother: () => void }) {
  const t = useT()
  const Heading = `h${headingLevel}` as 'h2' | 'h3'
  const message: ReactNode = success.type === 'redirect' ? t('formBuilder.redirecting') : success.message || t('formBuilder.received')
  return (
    <div role="status" className="flex flex-col items-start gap-4 py-4" data-form-state="sent">
      <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden>
        <CircleCheck className="size-6" />
      </span>
      <Heading ref={headingRef} tabIndex={-1} className="text-2xl font-semibold outline-none">
        {t('formBuilder.thanks')}
      </Heading>
      <p className="whitespace-pre-line text-lg text-muted-foreground" data-success-message>
        {message}
      </p>
      {success.type === 'another' && (
        <Button type="button" variant="outline" onClick={onAnother}>
          {success.anotherLabel || t('formBuilder.another')}
        </Button>
      )}
    </div>
  )
}
