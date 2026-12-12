/**
 * The newsletter's sign-up form (./newsletter-form.tsx), loaded only where a
 * page shows it: never while the newsletter is off (FEATURES.newsletter,
 * CMS_FEATURES_NEWSLETTER), when its callers render nothing. Server-rendered
 * like the rest of the page.
 */
import { lazy, Suspense, type ComponentProps } from 'react'

const Form = lazy(() => import('./newsletter-form').then((module) => ({ default: module.NewsletterForm })))

export type { NewsletterSubmit } from './newsletter-form'

export function NewsletterForm(props: ComponentProps<typeof Form>) {
  return (
    <Suspense fallback={<div aria-hidden className="min-h-11" />}>
      <Form {...props} />
    </Suspense>
  )
}
