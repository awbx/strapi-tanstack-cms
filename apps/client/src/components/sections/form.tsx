/**
 * A form of the form builder placed in a page (`sections.form`): the
 * block's title and intro beside the form, rendered by the same renderer
 * as the form's own page (features/forms). The form loads after the page
 * (it is the form's public JSON, cached and purged like the pages).
 * Nothing renders when the form builder is off, or when the form is not
 * public (an unlisted form's link is never put in a page).
 *
 * Component: sections.form
 */
import { FORMS_FEATURES } from '@cms/shared'
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useId } from 'react'

import { SectionContainer } from '@/components/generic/section-container'
import { Text } from '@/components/generic/text'
import { Skeleton } from '@/components/ui/skeleton'
import { formQueries } from '@/features/forms/api'
import { useLocale } from '@/lib/i18n/queries'
import type { SectionOf } from '@/lib/strapi/types'

// The renderer (every field type, conditions, validation): downloaded only
// for a page that has a form, never when the form builder is off.
const FormRenderer = lazy(() => import('@/features/forms/renderer').then((module) => ({ default: module.FormRenderer })))

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  )
}

export function Form({ formSlug, title, intro }: SectionOf<'sections.form'>) {
  const { locale } = useLocale()
  const titleId = useId()
  const { data: site, isPending } = useQuery({ ...formQueries.bySlug(formSlug, locale), enabled: FORMS_FEATURES.enabled && !!formSlug })
  if (!FORMS_FEATURES.enabled || !formSlug) return null
  if (!isPending && (!site || site.access !== 'public')) return null

  return (
    <SectionContainer layout="compact" aria-labelledby={title ? titleId : undefined} data-section="form">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="flex flex-col gap-4">
          {title && (
            <Text variant="h2" id={titleId}>
              {title}
            </Text>
          )}
          {intro && <Text variant="lead">{intro}</Text>}
        </div>
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-10">
          {site ? (
            <Suspense fallback={<FormSkeleton />}>
              <FormRenderer site={site} headingLevel={3} />
            </Suspense>
          ) : (
            <FormSkeleton />
          )}
        </div>
      </div>
    </SectionContainer>
  )
}
