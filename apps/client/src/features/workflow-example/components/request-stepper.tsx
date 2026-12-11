/*
 * The request form: Kind → Details → Contact → Review, built from the
 * stepper blocks (components/stepper) on a Formity flow. The draft lives in
 * Strapi: each step saves (POST, then PUT) before moving on, `?id=` names the
 * draft and `?step=` the step, so a reload resumes where the user was.
 */
import { type Flow, type s, type State, useFormity } from '@formity/react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { CircleCheck } from 'lucide-react'
import { parseAsString } from 'nuqs'
import { useCallback, useMemo, useRef, useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { z } from 'zod'

import { setStrapiErrors } from '@/components/forms/strapi-errors'
import { useStepHistory } from '@/components/stepper/hooks/use-step-history'
import { StepperSidebar } from '@/components/stepper/stepper-sidebar'
import { reachableStep, type StepDefinition, sidebarEntries } from '@/components/stepper/steps'
import type { StepperHandle, StepRender } from '@/components/stepper/types'

import { requestQueries, REQUESTS_KEY } from '../queries'
import {
  type ContactForm,
  contactFormSchema,
  type DetailsForm,
  detailsFormSchema,
  FIELD_STEPS,
  formErrorBody,
  type FieldStepId,
  type KindForm,
  kindFormSchema,
  type RequestFormValues,
  STEP_IDS,
  type StepId,
  toInput,
} from '../schemas'
import type { RequestKind, WorkflowRequest } from '@cms/strapi-schemas/workflow-example'

import { $api } from '@/lib/api'
import { DateTime } from './status-badge'
import { ContactStep, DetailsStep, KindStep, type RequestFlowParams, ReviewStep, type ServerFieldError } from './steps'
import { useT } from '@/lib/i18n/use-t'
import { getTranslator, type Translator } from '@/lib/i18n/translate'

type FlowSchema = {
  render: StepRender<StepId>
  struct: [
    s.Jump<s.Form<KindForm>>,
    s.Jump<s.Form<DetailsForm>>,
    s.Jump<s.Form<ContactForm>>,
    s.Jump<s.Form<Record<string, never>>>,
    s.Return<RequestFormValues>,
  ]
  inputs: RequestFormValues
  params: RequestFlowParams
}

const flow: Flow<FlowSchema> = [
  {
    jump: {
      id: 'kind',
      at: {
        form: {
          fields: (values) => ({
            kind: [values.kind, []],
            title: [values.title, []],
            description: [values.description, []],
            tags: [values.tags, []],
          }),
          render: (args) => ({ id: 'kind', node: <KindStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'details',
      at: {
        form: {
          fields: (values) => ({
            neededOn: [values.neededOn, []],
            site: [values.site, []],
            location: [values.location, []],
            items: [values.items, []],
          }),
          render: (args) => ({ id: 'details', node: <DetailsStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'contact',
      at: {
        form: {
          fields: (values) => ({
            contactName: [values.contactName, []],
            contactEmail: [values.contactEmail, []],
            contactPhone: [values.contactPhone, []],
            watchers: [values.watchers, []],
          }),
          render: (args) => ({ id: 'contact', node: <ContactStep {...args} /> }),
        },
      },
    },
  },
  {
    jump: {
      id: 'review',
      at: {
        form: {
          fields: () => ({}),
          render: (args) => ({ id: 'review', node: <ReviewStep {...args} /> }),
        },
      },
    },
  },
  { return: (values) => values as unknown as RequestFormValues },
]

/** `?id=` (the draft) travels with the stepper's own `?step=&at=`. */
const URL_KEYS = { id: parseAsString }

/** The steps as the sidebar lists them; Details' rules depend on the kind. */
export function requestSteps(kind: RequestKind | '', t: Translator = getTranslator('en')): StepDefinition<RequestFormValues, StepId>[] {
  return [
    { id: 'kind', label: t('requests.steps.kind'), schema: kindFormSchema },
    { id: 'details', label: t('requests.steps.details'), schema: detailsFormSchema(kind) },
    { id: 'contact', label: t('requests.steps.contact'), schema: contactFormSchema },
    // Never "done": reviewing is the last thing, not a step to complete.
    { id: 'review', label: t('requests.steps.review'), schema: z.custom(() => false) },
  ]
}

/**
 * A Formity state standing at `step`, with every earlier step behind it (so
 * Back walks them), all holding the saved values.
 */
function stateAt(step: StepId, values: RequestFormValues): State {
  const index = STEP_IDS.indexOf(step)
  return {
    points: STEP_IDS.slice(0, index + 1).map((_, slot) => ({ path: [{ type: 'list', slot }, { type: 'jump' }], values })),
    memory: { type: 'list', list: {} },
  } as unknown as State
}

/** Where to open the form: the asked step if the saved values allow it, else the furthest one they do. */
export function initialStep(values: RequestFormValues, asked: string | null | undefined, fallback: 'start' | 'furthest' | 'review'): StepId {
  const steps = requestSteps(values.kind)
  const reachable = reachableStep(steps, values)
  const askedIndex = STEP_IDS.indexOf(asked as StepId)
  if (askedIndex >= 0) return STEP_IDS[Math.min(askedIndex, reachable)]!
  if (fallback === 'start') return 'kind'
  if (fallback === 'review') return STEP_IDS[reachable]!
  return STEP_IDS[reachable]!
}

function errorList(body: unknown): ServerFieldError[] {
  const errors = (body as { error?: { details?: { errors?: { path?: (string | number)[]; message?: string }[] } } } | null)?.error?.details?.errors
  return (errors ?? []).flatMap((entry) => (entry.path?.length ? [{ path: entry.path, message: entry.message ?? 'Invalid value' }] : []))
}

export interface RequestStepperProps {
  /** The saved draft, or null for a new request. */
  request: WorkflowRequest | null
  values: RequestFormValues
  step: StepId
  submitLabel: string
  /** Where the draft id goes once created (`?id=` on /requests/new). */
  syncId?: boolean
}

export function RequestStepper({ request, values: initialValues, step, submitLabel, syncId = false }: RequestStepperProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const t = useT()
  const handle = useRef<StepperHandle<StepId>>(null)
  const draftId = useRef<string | null>(request?.documentId ?? null)
  const pendingErrors = useRef<ServerFieldError[]>([])
  const historyRef = useRef<ReturnType<typeof useStepHistory<StepId>> | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(request?.updatedAt ?? null)
  const [values, setValues] = useState(initialValues)
  const [resume] = useState(() => stateAt(step, initialValues))

  const create = $api.useMutation('post', '/workflow-example/requests', { meta: { invalidates: [REQUESTS_KEY] } })
  const update = $api.useMutation('put', '/workflow-example/requests/{documentId}', { meta: { invalidates: [REQUESTS_KEY] } })
  const submitRequest = $api.useMutation('post', '/workflow-example/requests/{documentId}/submit', {
    meta: { invalidates: [REQUESTS_KEY] },
  })

  const remember = useCallback(
    (saved: { data: WorkflowRequest }) => {
      queryClient.setQueryData(requestQueries.detail(saved.data.documentId).queryKey, saved)
      setSavedAt(saved.data.updatedAt)
    },
    [queryClient],
  )

  const save = useCallback(
    async (stepId: FieldStepId, all: RequestFormValues, form: UseFormReturn<never, object, never>) => {
      const data = toInput(stepId, all)
      try {
        if (draftId.current) {
          remember(await update.mutateAsync({ params: { path: { documentId: draftId.current } }, body: { data } }))
        } else {
          const created = await create.mutateAsync({ body: { data: { ...data, kind: all.kind as RequestKind } } })
          draftId.current = created.data.documentId
          remember(created)
          setCreatedId(created.data.documentId)
        }
        return true
      } catch (error) {
        setStrapiErrors(form, formErrorBody(error), t('requests.steps.saveFailed'))
        return false
      }
    },
    [create, update, remember, t],
  )

  const submit = useCallback(
    async (form: UseFormReturn<never, object, never>) => {
      const documentId = draftId.current
      if (!documentId) return false
      try {
        remember(await submitRequest.mutateAsync({ params: { path: { documentId } } }))
        await navigate({ to: '/requests/$documentId', params: { documentId } })
        return false
      } catch (error) {
        const fieldErrors = errorList(formErrorBody(error))
        const first = fieldErrors.map((entry) => FIELD_STEPS[String(entry.path[0])]).find(Boolean)
        if (first) {
          // Back to the first step with a problem, its errors shown on its fields.
          pendingErrors.current = fieldErrors
          setReviewing(true)
          handle.current?.jump(first)
          return false
        }
        setStrapiErrors(form, error, t('requests.steps.submitFailed'))
        return false
      }
    },
    [submitRequest, remember, navigate, t],
  )

  const onValuesChange = useCallback((patch: Partial<RequestFormValues>) => setValues((previous) => ({ ...previous, ...patch })), [])

  const params = useMemo<RequestFlowParams>(
    () => ({
      onValuesChange,
      onPersist: (state) => historyRef.current?.track(state),
      goBack: () => historyRef.current?.goBack() ?? false,
      handle,
      save,
      submit,
      reviewing,
      startReviewing: () => setReviewing(true),
      pendingErrors,
      submitLabel,
    }),
    [onValuesChange, save, submit, reviewing, submitLabel],
  )

  // The new draft's id joins the URL with the step it moves to.
  const keepValues = useMemo(() => (syncId && createdId ? { id: createdId } : undefined), [syncId, createdId])
  const rendered = useFormity<FlowSchema>({ flow, inputs: initialValues, params, initialState: resume })
  const history = useStepHistory({ render: rendered, stepIds: STEP_IDS, handle, resume, storageKey: 'workflow-example:request', keep: URL_KEYS, keepValues })
  historyRef.current = history

  const steps = requestSteps(values.kind, t)
  const entries = sidebarEntries(steps, values, rendered.id)
  const position = STEP_IDS.indexOf(rendered.id)

  return (
    <div className="grid gap-8 lg:grid-cols-[13rem_1fr] lg:gap-12">
      <aside className="hidden lg:block">
        <div className="sticky top-24 space-y-6">
          <StepperSidebar title={t('requests.steps.label')} entries={entries} handle={handle} />
          <SavedNote savedAt={savedAt} />
        </div>
      </aside>

      <div className="min-w-0 space-y-4">
        <div className="lg:hidden">
          <div className="flex items-baseline justify-between text-sm">
            <p className="font-medium">
              {t('requests.steps.stepOf', { current: position + 1, total: STEP_IDS.length })}
              <span className="text-muted-foreground"> · {steps[position]?.label}</span>
            </p>
            <SavedNote savedAt={savedAt} compact />
          </div>
          <div
            role="progressbar"
            aria-label={t('requests.steps.progress')}
            aria-valuemin={1}
            aria-valuemax={STEP_IDS.length}
            aria-valuenow={position + 1}
            className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full"
          >
            <div className="bg-primary h-full rounded-full transition-[width]" style={{ width: `${((position + 1) / STEP_IDS.length) * 100}%` }} />
          </div>
        </div>
        {rendered.node}
      </div>
    </div>
  )
}

function SavedNote({ savedAt, compact = false }: { savedAt: string | null; compact?: boolean }) {
  const t = useT()
  if (!savedAt) return compact ? null : <p className="text-muted-foreground px-3 text-xs">{t('requests.steps.eachSaved')}</p>
  return (
    <p className="text-muted-foreground flex items-center gap-1.5 text-xs sm:px-3" role="status">
      <CircleCheck aria-hidden className="size-3.5 text-emerald-600" />
      {t('requests.steps.saved')}
      {!compact && (
        <>
          {' '}
          <DateTime value={savedAt} />
        </>
      )}
    </p>
  )
}
