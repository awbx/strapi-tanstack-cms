import { Link } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'

/*
 * The status pages' layout (errors, not found, empty states): a large figure
 * in the display face, a title, a sentence, and the way out.
 */
export function ErrorPage({
  code,
  title,
  description,
  children,
  details,
}: {
  /** The big figure above the title: a status code, or a short word. */
  code?: string
  title: string
  description: string
  children: React.ReactNode
  /** Shown under the actions (dev only: the raw error). */
  details?: React.ReactNode
}) {
  return (
    <section role="alert" className="relative isolate overflow-hidden">
      {/* A soft vermilion glow behind the figure. */}
      <div
        aria-hidden
        className="absolute left-1/2 top-10 -z-10 size-[28rem] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />
      <div className="mx-auto flex min-h-[70vh] max-w-2xl flex-col items-center justify-center px-6 py-24 text-center">
        {code && (
          <p
            aria-hidden
            className="mb-6 font-display text-[7rem] leading-none font-semibold tracking-tighter text-primary sm:text-[9rem]"
          >
            {code}
          </p>
        )}
        <h1 className="text-3xl font-semibold sm:text-4xl">{title}</h1>
        <p className="mt-4 max-w-md text-pretty text-lg text-muted-foreground">{description}</p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">{children}</div>
        {details}
      </div>
    </section>
  )
}

export function HomeButton({ variant = 'outline' }: { variant?: 'default' | 'outline' }) {
  const t = useT()
  return (
    <Button asChild size="lg" variant={variant}>
      <Link to="/{-$locale}">{t('common.homePage')}</Link>
    </Button>
  )
}

/** A path marked gone (410) in Strapi's redirects: the content was removed for good. */
export function GonePage() {
  return (
    <ErrorPage code="410" title="This page is gone" description="The content that was here has been removed and will not come back.">
      <HomeButton variant="default" />
    </ErrorPage>
  )
}

/** "Not found" for a route: the page, article or event does not exist. */
export function NotFoundPage({
  title,
  description,
  back,
}: {
  title?: string
  description?: string
  /** A list to go back to (in the page's language), e.g. { to: '/{-$locale}/articles', label: 'All articles' }. */
  back?: { to: '/{-$locale}/articles' | '/{-$locale}/events'; label: string }
}) {
  const t = useT()
  return (
    <ErrorPage code="404" title={title ?? t('status.notFound')} description={description ?? t('status.notFoundText')}>
      {back && (
        <Button asChild size="lg">
          <Link to={back.to}>{back.label}</Link>
        </Button>
      )}
      <HomeButton variant={back ? 'outline' : 'default'} />
    </ErrorPage>
  )
}
