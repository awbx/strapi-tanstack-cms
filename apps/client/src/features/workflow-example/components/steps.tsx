/*
 * The request form's steps. Each renders StepForm (components/stepper) with
 * its schema; `onValid` saves the draft before the flow moves on, so a reload
 * resumes from Strapi, not from this browser.
 */
import type { Site } from '@cms/strapi-schemas/workflow-example'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { type RefObject, useEffect } from 'react'
import { type FieldPath, type UseFormReturn, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { TagsField } from '@/components/forms/fields/tags'
import { TextField } from '@/components/forms/fields/text'
import { TextareaField } from '@/components/forms/fields/textarea'
import { StepForm } from '@/components/stepper/step-form'
import type { StepComponentProps, StepParams } from '@/components/stepper/types'
import { Button } from '@/components/ui/button'

import { requestQueries } from '../queries'
import {
  type ContactForm,
  contactFormSchema,
  type DetailsForm,
  detailsFormSchema,
  type FieldStepId,
  type KindForm,
  kindFormSchema,
  needsLocation,
  type RequestFormValues,
  type StepId,
} from '../schemas'
import { formatDate, kindLabel } from '../status'
import { ItemsField, KindField, NativeSelectField, TagPickerField } from './fields'
import { useT } from '@/lib/i18n/use-t'

export interface ServerFieldError {
  path: (string | number)[]
  message: string
}

/** The flow's params: the stepper's own, plus how steps save and submit. */
export type RequestFlowParams = StepParams<RequestFormValues, StepId> & {
  /** Saves one step's fields as the draft (POST first, PUT after). */
  save: (step: FieldStepId, values: RequestFormValues, form: UseFormReturn<never, object, never>) => Promise<boolean>
  /** Submits the saved draft (Review). */
  submit: (form: UseFormReturn<never, object, never>) => Promise<boolean>
  /** Arrived from Review's "Edit": the step returns there. */
  reviewing: boolean
  startReviewing: () => void
  /** Server errors waiting for their step to mount (a submit refused on another step). */
  pendingErrors: RefObject<ServerFieldError[]>
  submitLabel: string
}

type Props<F extends object> = Omit<StepComponentProps<F & Record<string, unknown>, RequestFormValues, StepId>, 'params' | 'fields'> & {
  fields: F
  params: RequestFlowParams
}

/** Puts the server's errors for this step's fields on its form, once mounted. */
function PendingErrors<F extends object>({ form, pending }: { form: UseFormReturn<F, object, F>; pending: RefObject<ServerFieldError[]> }) {
  useEffect(() => {
    const names = new Set(Object.keys(form.getValues()))
    const mine = pending.current.filter((error) => names.has(String(error.path[0])))
    if (mine.length === 0) return
    pending.current = pending.current.filter((error) => !mine.includes(error))
    for (const error of mine) {
      form.setError(error.path.join('.') as FieldPath<F>, { type: 'server', message: error.message }, { shouldFocus: true })
    }
  }, [form, pending])
  return null
}

const asForm = <F extends object>(form: UseFormReturn<F, object, F>) => form as unknown as UseFormReturn<never, object, never>

export function KindStep({ params, values, fields, ...flow }: Props<KindForm>) {
  const tags = useSuspenseQuery(requestQueries.tags()).data.data
  const t = useT()
  return (
    <StepForm
      title={t('requests.form.kindTitle')}
      description={t('requests.form.kindText')}
      schema={kindFormSchema}
      defaultValues={fields}
      isFirst
      edit={params.reviewing}
      reviewId="review"
      params={params}
      onValid={(fields, form) => params.save('kind', { ...values, ...fields }, asForm(form))}
      {...flow}
    >
      {(form) => (
        <>
          <PendingErrors form={form} pending={params.pendingErrors} />
          <KindField control={form.control} name="kind" label={t('requests.form.kindLabel')} />
          <div className="md:col-span-2">
            <TextField control={form.control} name="title" label={t('requests.form.title')} placeholder={t('requests.form.titlePlaceholder')} required maxLength={120} />
          </div>
          <div className="md:col-span-2">
            <TextareaField
              control={form.control}
              name="description"
              label={t('requests.form.description')}
              description={t('requests.form.descriptionHelp')}
              rows={4}
              maxLength={2000}
            />
          </div>
          <TagPickerField
            control={form.control}
            name="tags"
            label={t('requests.form.tags')}
            description={t('requests.form.tagsHelp')}
            options={tags.map((tag) => ({ value: tag.documentId, label: tag.name }))}
          />
        </>
      )}
    </StepForm>
  )
}

export function DetailsStep({ params, values, fields, ...flow }: Props<DetailsForm>) {
  const sites = useSuspenseQuery(requestQueries.sites()).data.data
  const equipment = useSuspenseQuery(requestQueries.equipment()).data.data
  const kind = values.kind
  const t = useT()
  return (
    <StepForm
      title={t('requests.form.detailsTitle')}
      description={kind === 'equipment' ? t('requests.form.detailsEquipment') : t('requests.form.detailsWhere')}
      schema={detailsFormSchema(kind)}
      defaultValues={fields}
      edit={params.reviewing}
      reviewId="review"
      params={params}
      onValid={(fields, form) => params.save('details', { ...values, ...fields }, asForm(form))}
      {...flow}
    >
      {(form) => (
        <>
          <PendingErrors form={form} pending={params.pendingErrors} />
          <TextField control={form.control} name="neededOn" label={t('requests.form.neededOn')} type="date" min={new Date().toISOString().slice(0, 10)} required />
          <div className="hidden md:block" />
          {needsLocation(kind) && <LocationFields form={form} sites={sites} />}
          {kind === 'equipment' && <ItemsField control={form.control} equipment={equipment} />}
        </>
      )}
    </StepForm>
  )
}

function LocationFields({
  form,
  sites,
}: {
  form: UseFormReturn<DetailsForm, object, DetailsForm>
  sites: readonly Site[]
}) {
  const siteId = useWatch({ control: form.control, name: 'site' })
  const site = sites.find((entry) => entry.documentId === siteId)
  const t = useT()
  return (
    <>
      <NativeSelectField
        control={form.control}
        name="site"
        label={t('requests.form.site')}
        placeholder={t('requests.form.sitePlaceholder')}
        required
        description={site?.address ?? undefined}
        options={sites.map((entry) => ({ value: entry.documentId, label: entry.name }))}
        onValueChange={() => form.setValue('location', '')}
      />
      <NativeSelectField
        control={form.control}
        name="location"
        label={t('requests.form.location')}
        placeholder={site ? t('requests.form.locationPlaceholder') : t('requests.form.siteFirst')}
        required
        disabled={!site}
        options={(site?.locations ?? []).map((location) => ({
          value: location.documentId,
          label: location.capacity ? t('requests.form.upTo', { name: location.name, capacity: location.capacity }) : location.name,
        }))}
      />
    </>
  )
}

export function ContactStep({ params, values, fields, ...flow }: Props<ContactForm>) {
  const t = useT()
  return (
    <StepForm
      title={t('requests.form.contactTitle')}
      description={t('requests.form.contactText')}
      schema={contactFormSchema}
      defaultValues={fields}
      edit={params.reviewing}
      reviewId="review"
      params={params}
      onValid={(fields, form) => params.save('contact', { ...values, ...fields }, asForm(form))}
      {...flow}
    >
      {(form) => (
        <>
          <PendingErrors form={form} pending={params.pendingErrors} />
          <TextField control={form.control} name="contactName" label={t('requests.form.name')} autoComplete="name" required maxLength={100} />
          <TextField control={form.control} name="contactEmail" label={t('requests.form.email')} type="email" autoComplete="email" required />
          <TextField
            control={form.control}
            name="contactPhone"
            label={t('requests.form.phone')}
            type="tel"
            autoComplete="tel"
            placeholder="+212600000000"
            description={t('requests.form.phoneHelp')}
          />
          <div className="hidden md:block" />
          <div className="md:col-span-2">
            <TagsField
              control={form.control}
              name="watchers"
              label={t('requests.form.watchers')}
              type="email"
              placeholder={t('requests.form.watchersPlaceholder')}
              description={t('requests.form.watchersHelp')}
            />
          </div>
        </>
      )}
    </StepForm>
  )
}

const reviewSchema = z.object({})

export function ReviewStep({ params, values, fields: _fields, ...flow }: Props<Record<string, never>>) {
  const sites = useSuspenseQuery(requestQueries.sites()).data.data
  const equipment = useSuspenseQuery(requestQueries.equipment()).data.data
  const tags = useSuspenseQuery(requestQueries.tags()).data.data
  const site = sites.find((entry) => entry.documentId === values.site)
  const location = site?.locations.find((entry) => entry.documentId === values.location)
  const t = useT()

  const edit = (step: FieldStepId) => {
    params.startReviewing()
    flow.jump(step, {} as never)
  }

  return (
    <StepForm
      title={t('requests.form.reviewTitle')}
      description={t('requests.form.reviewText')}
      schema={reviewSchema}
      defaultValues={{}}
      params={params}
      submitLabel={params.submitLabel}
      onValid={(_fields, form) => params.submit(asForm(form))}
      {...flow}
    >
      {() => (
        <div className="space-y-4 md:col-span-2">
          <ReviewSection title={t('requests.form.request')} onEdit={() => edit('kind')}>
            <ReviewRow label={t('requests.steps.kind')} value={values.kind ? kindLabel(t, values.kind) : ''} />
            <ReviewRow label={t('requests.form.title')} value={values.title} />
            <ReviewRow label={t('requests.form.description')} value={values.description} />
            <ReviewRow
              label={t('requests.form.tags')}
              value={values.tags.map((id) => tags.find((tag) => tag.documentId === id)?.name ?? id).join(', ')}
            />
          </ReviewSection>
          <ReviewSection title={t('requests.steps.details')} onEdit={() => edit('details')}>
            <ReviewRow label={t('requests.form.neededOn')} value={formatDate(values.neededOn, false, t.locale)} />
            {needsLocation(values.kind) && <ReviewRow label={t('requests.form.location')} value={location && site ? `${location.name}, ${site.name}` : ''} />}
            {values.kind === 'equipment' && (
              <ReviewRow
                label={t('requests.form.items')}
                value={values.items
                  .map((item) => `${item.quantity} × ${equipment.find((entry) => entry.documentId === item.equipment)?.name ?? t('requests.form.unknown')}${item.note ? ` (${item.note})` : ''}`)
                  .join('\n')}
              />
            )}
          </ReviewSection>
          <ReviewSection title={t('requests.steps.contact')} onEdit={() => edit('contact')}>
            <ReviewRow label={t('requests.form.name')} value={values.contactName} />
            <ReviewRow label={t('requests.form.email')} value={values.contactEmail} />
            <ReviewRow label={t('requests.form.phone')} value={values.contactPhone} />
            <ReviewRow label={t('requests.form.watchers')} value={values.watchers.join(', ')} />
          </ReviewSection>
        </div>
      )}
    </StepForm>
  )
}

function ReviewSection({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) {
  const t = useT()
  return (
    <section aria-label={title} className="rounded-xl border">
      <header className="flex items-center justify-between border-b px-4 py-2.5">
        <h3 className="text-sm font-semibold tracking-wide uppercase">{title}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={t('requests.form.editSection', { section: title.toLowerCase() })}>
          <Pencil aria-hidden />
          {t('requests.form.edit')}
        </Button>
      </header>
      <dl className="divide-y text-sm">{children}</dl>
    </section>
  )
}

function ReviewRow({ label, value }: { label: string; value?: string | null }) {
  const t = useT()
  return (
    <div className="grid gap-1 px-4 py-2.5 sm:grid-cols-[9rem_1fr] sm:gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words whitespace-pre-line">{value || <span className="text-muted-foreground font-normal">{t('requests.form.notGiven')}</span>}</dd>
    </div>
  )
}
