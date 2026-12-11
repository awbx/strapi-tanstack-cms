/**
 * A form of the form builder on its own page: `/forms/<slug>`,
 * `/fr/forms/<slug>`; an unlisted form's link adds `?token=`.
 * See features/forms/page.ts for the access rules and cache headers.
 */
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { ContentContainer } from '@/components/layout/content-container'
import { NotFoundPage } from '@/components/status/error-page'
import { formQueries } from '@/features/forms/api'
import { profileOf } from '@/features/forms/model'
import { formLanguages, formPath, formSearch, isPrivateForm, loadForm, tokenMeta } from '@/features/forms/page'
import { FormRenderer } from '@/features/forms/renderer'
import { useLocale } from '@/lib/i18n/queries'
import { translatorOf } from '@/lib/i18n/translate'
import { useT } from '@/lib/i18n/use-t'
import { breadcrumbJsonLd, jsonLd } from '@/lib/utils/json-ld'
import { seoHead } from '@/lib/utils/meta'

import { homeCrumb, loadSeoSite } from '../-seo'

export const Route = createFileRoute('/{-$locale}/forms/$formSlug/')({
  validateSearch: (search: Record<string, unknown>) => formSearch(search),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ context, params, deps, location }) => {
    const site = await loadForm(context, params.formSlug, deps.token, location.href)
    const seo = await loadSeoSite(context)
    return {
      title: site.title,
      description: site.description,
      noindex: isPrivateForm(site),
      hasToken: Boolean(deps.token),
      site: seo,
      ...formLanguages(site, formPath, context),
    }
  },
  head: ({ loaderData, match }) => {
    const t = translatorOf(match.context)
    if (!loaderData) return { meta: [{ title: t('formBuilder.notFound') }] }
    const { title, description, noindex, hasToken, site, links } = loaderData
    const head = seoHead({
      metadata: noindex ? ({ noindex: true } as never) : null,
      title,
      description,
      languages: { links },
      site,
      jsonLd: noindex ? undefined : (url) => [jsonLd(breadcrumbJsonLd([homeCrumb(site, t), { name: title, path: url }], site.origin))],
    })
    // The secret link must not leak as a referrer.
    return { ...head, meta: [...(head.meta ?? []), ...tokenMeta(Boolean(hasToken))] }
  },
  component: FormPage,
  notFoundComponent: FormNotFound,
})

function FormNotFound() {
  const t = useT()
  return <NotFoundPage title={t('formBuilder.notFound')} description={t('formBuilder.notFoundText')} />
}

function FormPage() {
  const { formSlug } = Route.useParams()
  const { token } = Route.useSearch()
  const { locale } = useLocale()
  const session = Route.useRouteContext({ select: (context) => context.session })
  const { data: site } = useSuspenseQuery(formQueries.bySlug(formSlug, locale, token))
  const profile = profileOf(session?.user as Record<string, unknown> | undefined)

  return (
    <article lang={site.form.locale} className="pb-24">
      <ContentContainer width="sm" className="pt-12 sm:pt-16 lg:pt-20">
        <header className="flex flex-col gap-4">
          <h1 className="text-4xl leading-[1.05] font-semibold text-balance sm:text-5xl">{site.title}</h1>
          {site.description && <p className="max-w-2xl text-pretty whitespace-pre-line text-xl leading-relaxed text-muted-foreground">{site.description}</p>}
        </header>
        <div className="mt-10 rounded-2xl border border-border bg-card p-6 shadow-sm sm:mt-12 sm:p-10">
          <FormRenderer site={site} token={token} profile={profile} />
        </div>
      </ContentContainer>
    </article>
  )
}
