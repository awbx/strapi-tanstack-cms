import type { Back, GetState, Jump, Next, SetState } from '@formity/react'
import { type ReactNode, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { DefaultValues, FieldErrors, FieldValues, Resolver, UseFormReturn } from 'react-hook-form'
import type { z } from 'zod'

import { SuperForm } from '@/components/forms/super-form'
import { useTypedForm } from '@/components/forms/use-typed-form'

import { StepFooter, type StepFooterLabels } from './step-footer'
import { StepLayout } from './step-layout'
import type { StepParams } from './types'
import { useT } from '@/lib/i18n/use-t'
import { useSchemaResolver } from '@/components/forms/resolver'

interface StepFormProps<T extends FieldValues, TValues extends object, TId extends string> {
  title: string
  description?: string
  schema: z.ZodType<T, T>
  /** Formity hands back the values it holds for this step, so this doubles as restore. */
  defaultValues: T
  params: StepParams<TValues, TId>
  next: Next<T>
  back: Back<T>
  jump: Jump<T>
  getState: GetState<T>
  setState: SetState
  /** Coming from a review step: submitting returns there (`reviewId`) instead of walking on. */
  edit?: boolean
  reviewId?: TId
  isFirst?: boolean
  submitLabel?: string
  labels?: StepFooterLabels
  /** Async gate before validation (a confirmation, say); false stays on the step. */
  onBeforeSubmit?: () => Promise<boolean>
  /**
   * Async gate after the schema passes, before the flow advances: save a draft,
   * check with the server. False stays on the step (set the errors on `form`).
   */
  onValid?: (values: T, form: UseFormReturn<T, object, T>) => Promise<boolean>
  /** A Skip control that advances with the step's defaults, bypassing validation. */
  skippable?: boolean
  /**
   * After the schema passes, before the flow moves: save the step (to the
   * server, say). False stays on the step; put the reason on `form`.
   */
  onStepSubmit?: (values: T, form: UseFormReturn<T, object, T>) => Promise<boolean>
  /** Field names as the error summary reads them (`{ firstName: 'First name' }`). */
  fieldLabels?: Partial<Record<keyof T & string, string>>
  children: (form: UseFormReturn<T, object, T>) => ReactNode
}

/**
 * The one bridge between Formity's flow control and the forms: steps render
 * this and describe their fields, never touching `useFormity` themselves.
 */
export function StepForm<T extends FieldValues, TValues extends object, TId extends string>({
  title,
  description,
  schema,
  defaultValues,
  params,
  next,
  back,
  jump,
  getState,
  setState,
  edit = false,
  reviewId,
  isFirst = false,
  submitLabel,
  labels,
  onBeforeSubmit,
  onValid,
  skippable = false,
  onStepSubmit,
  fieldLabels,
  children,
}: StepFormProps<T, TValues, TId>) {
  // Announced to screen readers after a submit that did not pass (the first invalid field gets focus).
  const [announcement, setAnnouncement] = useState('')
  const t = useT()
  const announce = (errors: FieldErrors<T>) => {
    const names = Object.keys(errors).filter((name) => name !== 'root')
    const labels = names.map((name) => fieldLabels?.[name as keyof T & string] ?? name)
    setAnnouncement(labels.length ? t('forms.checkFields', { count: labels.length, fields: labels.join(', ') }) : '')
  }

  const form = useTypedForm<T, T>({
    defaultValues: defaultValues as DefaultValues<T>,
    resolver: useSchemaResolver(schema) as Resolver<T, object, T>,
  })

  const notify = useRef(params.onValuesChange)
  notify.current = params.onValuesChange
  const persist = useRef(params.onPersist)
  persist.current = params.onPersist
  // Rebuilt every render as Formity advances: read at call time.
  const snapshot = useRef(getState)
  snapshot.current = getState

  useEffect(() => {
    const publish = (values: FieldValues) => {
      // The live fields too, so a refresh mid-step keeps them.
      const state = snapshot.current(values as T)
      // The flow's committed values (loop accumulators, variables) under this step's live fields.
      const committed = state.points.at(-1)?.values as Partial<TValues> | undefined
      notify.current({ ...committed, ...values } as Partial<TValues>)
      persist.current(state)
    }
    publish(form.getValues())
    return form.subscribe({ formState: { values: true }, callback: ({ values }) => publish(values) })
  }, [form])

  useImperativeHandle(
    params.handle,
    () => ({
      // Sidebar navigation skips validation on purpose: it only targets reached steps.
      jump: (target: TId) => jump(target, form.getValues()),
      restore: setState,
    }),
    [form, jump, setState],
  )

  return (
    <SuperForm
      form={form}
      onBeforeSubmit={onBeforeSubmit}
      onError={announce}
      onSubmit={async (values) => {
        setAnnouncement('')
        // Both names gate the same moment (after the schema passes, before the flow moves).
        for (const gate of [onStepSubmit, onValid]) {
          if (gate && !(await gate(values, form))) {
            announce(form.formState.errors)
            return
          }
        }
        if (edit && reviewId) jump(reviewId, values)
        else next(values)
      }}
    >
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <StepLayout
        title={title}
        description={description}
        focusOnMount={params.focusHeading?.current ?? false}
        footer={
          <StepFooter
            edit={edit}
            isFirst={isFirst}
            submitLabel={submitLabel}
            labels={labels}
            onSkip={skippable ? () => next(defaultValues) : undefined}
            onBack={() => {
              // History first, so this button and the browser's are inverses.
              if (!params.goBack()) back(form.getValues())
            }}
          />
        }
      >
        {children(form)}
      </StepLayout>
    </SuperForm>
  )
}
