/**
 * A form for an iframe in another site: `/forms/<slug>/embed` (and
 * `/fr/forms/<slug>/embed`, `?token=` for an unlisted form). The form alone,
 * without the site's header, footer and banners (staticData.bare); any site
 * may frame it (server.ts: `frame-ancestors *`). It tells the parent page
 * its height and when it was sent (features/forms/embed.ts); links open in
 * a new tab, a redirect after sending takes the top page.
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, isRedirect } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'

import { formQueries } from '@/features/forms/api'
import { embedSourcePage, postToParent } from '@/features/forms/embed'
import { formPath, formSearch, loadForm, tokenMeta } from '@/features/forms/page'
import { FormRenderer } from '@/features/forms/renderer'
import { localizeHref } from '@/lib/i18n/locales'
import { useLocale } from '@/lib/i18n/queries'
import { translatorOf } from '@/lib/i18n/translate'
import { useT } from '@/lib/i18n/use-t'

export const Route = createFileRoute('/{-$locale}/forms/$formSlug/embed')({
  staticData: { bare: true },
  validateSearch: (search: Record<string, unknown>) => formSearch(search),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ context, params, deps, location }) => {
    try {
      const site = await loadForm(context, params.formSlug, deps.token, location.href)
      return { title: site.title, signIn: false, hasToken: Boolean(deps.token) }
    } catch (error) {
      // Signed-in only: the sign-in page cannot be framed; a link to the form's page instead.
      if (isRedirect(error)) return { title: params.formSlug, signIn: true, hasToken: Boolean(deps.token) }
      throw error
    }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    return {
      meta: [
        { title: loaderData ? t('formBuilder.embedTitle', { title: loaderData.title }) : t('formBuilder.notFound') },
        // The form's own page is the one to index.
        { name: 'robots', content: 'noindex' },
        // The secret link must not leak as a referrer.
        ...tokenMeta(Boolean(loaderData?.hasToken)),
      ],
    }
  },
  component: EmbeddedForm,
  notFoundComponent: EmbedNotFound,
})

function EmbedNotFound() {
  const t = useT()
  return (
    <div className="p-6" role="alert">
      <h1 className="text-xl font-semibold">{t('formBuilder.notFound')}</h1>
      <p className="mt-2 text-muted-foreground">{t('formBuilder.notFoundText')}</p>
    </div>
  )
}

/** Opens `url` in the top page (the embedding site), else in a new tab. */
function openInTop(url: string) {
  const absolute = new URL(url, window.location.origin).href
  try {
    if (window.top && window.top !== window) {
      window.top.location.href = absolute
      return
    }
  } catch {
    // The browser refused to navigate the top page: below.
  }
  if (window.top === window) window.location.assign(absolute)
  else window.open(absolute, '_blank', 'noopener')
}

function EmbeddedForm() {
  const { signIn } = Route.useLoaderData()
  return signIn ? <SignInFirst /> : <EmbeddedFormBody />
}

function SignInFirst() {
  const t = useT()
  const { formSlug } = Route.useParams()
  const { config, locale } = useLocale()
  useEffect(() => postToParent({ type: 'cms-form:height', slug: formSlug, height: document.documentElement.scrollHeight }), [formSlug])
  return (
    <div className="flex flex-col items-start gap-3 p-6" data-form-state="sign-in">
      <h1 className="text-xl font-semibold">{t('formBuilder.signInTitle')}</h1>
      <p className="text-muted-foreground">{t('formBuilder.signInText')}</p>
      <a
        href={localizeHref(formPath(formSlug), locale, config)}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary underline underline-offset-4"
      >
        {t('formBuilder.openFormPage')}
      </a>
    </div>
  )
}

function EmbeddedFormBody() {
  const t = useT()
  const { formSlug } = Route.useParams()
  const { token } = Route.useSearch()
  const { locale, config } = useLocale()
  const { data: site } = useSuspenseQuery(formQueries.bySlug(formSlug, locale, token))
  const root = useRef<HTMLDivElement>(null)
  // The embedding page (`?source=` from embed.js, else the referrer): the submission's sourcePage.
  const [sourcePage, setSourcePage] = useState<string>()
  useEffect(() => {
    setSourcePage(embedSourcePage(window.location.search, document.referrer, window.location.pathname))
    // On the embedding page's own background (SPEC.md §16).
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
  }, [])

  // The height, whenever it changes (steps, conditions, errors, the success message).
  useEffect(() => {
    const element = root.current
    if (!element) return
    let last = 0
    const report = () => {
      const height = Math.ceil(element.getBoundingClientRect().height)
      if (height === last) return
      last = height
      postToParent({ type: 'cms-form:height', slug: formSlug, height, title: site.title })
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(element)
    return () => observer.disconnect()
  }, [formSlug, site.title])

  return (
    <div
      ref={root}
      lang={site.form.locale}
      className="flow-root"
      data-form-embed={formSlug}
      // Links (the privacy policy, the form's own page) leave the frame.
      onClickCapture={(event) => {
        const anchor = (event.target as HTMLElement).closest('a')
        if (anchor && !anchor.target) {
          anchor.target = '_blank'
          anchor.rel = 'noopener noreferrer'
        }
      }}
    >
      <div className="flex flex-col gap-6 p-4 sm:p-6">
        <h1 className="text-2xl font-semibold text-balance">{site.title}</h1>
        {site.description && <p className="-mt-3 whitespace-pre-line text-muted-foreground">{site.description}</p>}
        <FormRenderer
          site={site}
          token={token}
          sourcePage={sourcePage}
          onSubmitted={(_success, id) => postToParent({ type: 'cms-form:submitted', slug: formSlug, id })}
          onStepChange={(step) => postToParent({ type: 'cms-form:step', slug: formSlug, step })}
          onRedirect={openInTop}
        />
        {site.access === 'public' && (
          <p className="text-xs text-muted-foreground">
            <a href={localizeHref(formPath(formSlug), site.form.locale, config)} className="underline underline-offset-2 hover:text-foreground">
              {t('formBuilder.openFormPage')}
            </a>
          </p>
        )}
      </div>
    </div>
  )
}
