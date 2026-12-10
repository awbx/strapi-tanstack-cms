/**
 * Route templates, in the shape of the hand-written content routes
 * (apps/client/src/routes/articles*, events*): colocated `-queries.ts`
 * factories on `$api.queryOptions`, loaders that `ensureQueryData`, components
 * that `useSuspenseQuery`, list state in the URL through nuqs parsers.
 *
 * Output follows apps/client's formatting: single quotes, no semicolons.
 */
import type { DetailField, ScaffoldPlan } from './plan.js'

const list = (values: string[]) => `[${values.map((v) => `'${v}'`).join(', ')}]`

/** Import lines grouped like apps/client: packages, `@/`, relative; sorted within a group. */
export function importBlock(groups: string[][]): string {
  return groups
    .map((group) => [...new Set(group)].sort((a, b) => importPath(a).localeCompare(importPath(b))))
    .filter((group) => group.length > 0)
    .map((group) => group.join('\n'))
    .join('\n\n')
}
const importPath = (line: string) => line.slice(line.lastIndexOf(' from ') + 7)

/** `{cond && <el />}`, wrapped in parentheses past 120 columns (like prettier). */
export function jsxAnd(indent: string, cond: string, jsx: string): string[] {
  const line = `${indent}{${cond} && ${jsx}}`
  return line.length <= 120 ? [line] : [`${indent}{${cond} && (`, `${indent}  ${jsx}`, `${indent})}`]
}

// ─── -queries.ts ──────────────────────────────────────────────────────────────

export function queriesFile(plan: ScaffoldPlan): string {
  return plan.kind === 'single' ? singleQueriesFile(plan) : collectionQueriesFile(plan)
}

function populateLiteral(plan: ScaffoldPlan): string {
  const entries = plan.listPopulate.map(({ attr, fields }) => (fields ? `${attr}: { fields: ${list(fields)} }` : `${attr}: true`))
  return `{ ${entries.join(', ')} }`
}

function filtersExpression(plan: ScaffoldPlan): string {
  const one = (f: ScaffoldPlan['filters'][number]) => `{ ${f.attr}: { ${f.slugField}: { $eq: ${f.attr} } } }`
  if (plan.filters.length === 1) {
    const [f] = plan.filters
    return `${f.attr} ? ${one(f)} : {}`
  }
  return `{ ${plan.filters.map((f) => `...(${f.attr} ? ${one(f)} : {})`).join(', ')} }`
}

/** `{ <attr>: { fields: ['slug', 'locale'] } }`: a document's other language versions (the switch, hreflang). */
const LOCALIZATIONS = "localizations: { fields: ['slug', 'locale'] }"

function collectionQueriesFile(plan: ScaffoldPlan): string {
  const { camel, pascal, pluralCamel, constPrefix, label, routePath, apiPath, preset, filters, previewKind, localized } = plan
  const params = ['page', ...filters.map((f) => f.attr), ...(localized ? ['locale'] : [])]
  const detailRoute = `${routePath}/$${plan.param}`
  const bySlug = Boolean(plan.slugField)
  const out: string[] = []

  out.push('/**')
  out.push(` * ${label} query factories and the list's URL state (\`${routePath}\`, \`${detailRoute}\`).`)
  out.push(' */')
  out.push(
    importBlock([
      [
        // With preview, the preset comes through documentQueries.
        ...(preset && !previewKind ? [`import { ${preset} } from '@cms/strapi-client/presets'`] : []),
        `import { ${filters.length ? 'parseAsInteger, parseAsString' : 'parseAsInteger'} } from 'nuqs'`,
      ],
      [
        `import { $api } from '@/lib/api'`,
        ...(localized && bySlug ? [`import { withLocaleFallback } from '@/lib/i18n/fallback'`] : []),
        ...(previewKind
          ? [
              `import { inPreview } from '@/lib/preview/queries'`,
              `import type { PreviewState } from '@/lib/preview/preview'`,
              `import { documentQueries } from '@/lib/strapi/documents'`,
            ]
          : []),
      ],
      localized && bySlug ? [`import type { Lang } from '../-queries'`] : [],
    ]),
  )
  out.push('')
  out.push(`export const ${constPrefix}_PAGE_SIZE = 12`)
  out.push('')
  const example = [`page=2`, ...filters.map((f) => `${f.attr}=<${f.target.singularName} slug>`)].join('&')
  out.push(`/** \`${routePath}?${example}\` */`)
  out.push(`export const ${pluralCamel}Search = {`)
  out.push('  page: parseAsInteger.withDefault(1),')
  for (const f of filters) out.push(`  ${f.attr}: parseAsString,`)
  out.push('}')
  out.push('')
  out.push(`export interface ${pascal}ListParams {`)
  out.push('  page: number')
  for (const f of filters) out.push(`  ${f.attr}: string | null`)
  if (localized) {
    out.push(`  /** The page's language: the list shows the ${plan.pluralLabel.toLowerCase()} that have a version in it. */`)
    out.push('  locale: string')
  }
  out.push('}')
  out.push('')
  if (bySlug) {
    out.push(`/** ${/^[aeiou]/i.test(label) ? 'An' : 'A'} ${label.toLowerCase()}'s unprefixed path from its slug. */`)
    out.push(`export const ${camel}Path = (slug: string) => \`${routePath}/\${encodeURIComponent(slug)}\``)
    out.push('')
  }
  out.push(`export const ${camel}Queries = {`)
  const shows = [
    plan.coverField && 'cover',
    ...plan.listPopulate.filter((p) => p.fields).map((p) => `${p.attr} ${p.fields!.join(' and ')}`),
  ].filter(Boolean)
  const cards = shows.length ? `Cards: ${shows.join(', ')}` : 'Cards: scalar fields only'
  out.push(`  /** ${cards}${plan.metadataField ? ', no SEO metadata' : ''}. */`)
  out.push(`  list: ({ ${params.join(', ')} }: ${pascal}ListParams) =>`)
  out.push(`    $api.queryOptions('get', '${apiPath}', {`)
  out.push('      params: {')
  out.push('        query: {')
  out.push(`          fields: ${list(plan.cardFields)},`)
  if (plan.listPopulate.length) out.push(`          populate: ${populateLiteral(plan)},`)
  if (filters.length) out.push(`          filters: ${filtersExpression(plan)},`)
  out.push(`          sort: ['${plan.sort}'],`)
  if (localized) out.push('          locale,')
  out.push(`          pagination: { page, pageSize: ${constPrefix}_PAGE_SIZE },`)
  out.push('        },')
  out.push('      },')
  out.push('    }),')
  out.push('')
  if (bySlug && previewKind) {
    // The query of lib/strapi/documents.ts, shared with the preview's server-side fetch.
    out.push(
      "  /** In preview mode (`preview`), the draft or published version; the default locale's when it has none in `locale`. */",
    )
    out.push('  bySlug: (slug: string, { locale, defaultLocale }: Lang, preview: PreviewState | null = null) =>')
    out.push('    withLocaleFallback(')
    out.push(
      `      (l) => inPreview($api.queryOptions('get', '${apiPath}', { params: { query: documentQueries.${previewKind}(slug, l) } }), '${previewKind}', slug, l, preview),`,
    )
    out.push('      locale,')
    out.push('      defaultLocale,')
    out.push('    ),')
  } else if (bySlug && localized) {
    const populate = preset ? `{ ...${preset}, ${LOCALIZATIONS} }` : `{ ${LOCALIZATIONS} }`
    out.push("  /** The default locale's version when it has none in `locale`; with its other language versions. */")
    out.push('  bySlug: (slug: string, { locale, defaultLocale }: Lang) =>')
    out.push('    withLocaleFallback(')
    out.push('      (l) =>')
    out.push(`        $api.queryOptions('get', '${apiPath}', {`)
    out.push('          params: {')
    out.push('            query: {')
    out.push(`              filters: { ${plan.slugField}: { $eq: slug } },`)
    out.push(`              populate: ${populate},`)
    out.push('              pagination: { page: 1, pageSize: 1 },')
    out.push('              locale: l,')
    out.push('            },')
    out.push('          },')
    out.push('        }),')
    out.push('      locale,')
    out.push('      defaultLocale,')
    out.push('    ),')
  } else if (bySlug) {
    out.push('  bySlug: (slug: string) =>')
    out.push(`    $api.queryOptions('get', '${apiPath}', {`)
    out.push('      params: {')
    out.push('        query: {')
    out.push(`          filters: { ${plan.slugField}: { $eq: slug } },`)
    if (preset) out.push(`          populate: ${preset},`)
    out.push('          pagination: { page: 1, pageSize: 1 },')
    out.push('        },')
    out.push('      },')
    out.push('    }),')
  } else {
    const query = [preset && `populate: ${preset}`, localized && 'locale'].filter(Boolean).join(', ')
    out.push(`  byId: (documentId: string${localized ? ', locale: string' : ''}) =>`)
    out.push(`    $api.queryOptions('get', '${apiPath}/{id}', {`)
    out.push(`      params: { path: { id: documentId }${query ? `, query: { ${query} }` : ''} },`)
    out.push('    }),')
  }
  for (const f of filters) {
    const targetLocalized = f.target.localized
    out.push('')
    out.push(`  /** ${f.target.displayName ?? f.attr} ${f.labelField}s and ${f.slugField}s, for the list filter. */`)
    out.push(`  ${f.optionsFactory}: (${targetLocalized ? 'locale: string' : ''}) =>`)
    out.push(`    $api.queryOptions('get', '${f.targetPath}', {`)
    out.push('      params: {')
    out.push(
      `        query: { fields: ${list([f.labelField, f.slugField])}, sort: ['${f.labelField}:asc'], pagination: { page: 1, pageSize: 100 }${targetLocalized ? ', locale' : ''} },`,
    )
    out.push('      },')
    out.push('    }),')
  }
  out.push('}')
  out.push('')
  return out.join('\n')
}

function singleQueriesFile(plan: ScaffoldPlan): string {
  const { camel, label, apiPath, preset, localized } = plan
  const out: string[] = []
  out.push('/**')
  out.push(` * ${label} query factory (\`${plan.routePath}\`): the \`${plan.model.uid}\` single type.`)
  out.push(' */')
  out.push(
    importBlock([
      preset ? [`import { ${preset} } from '@cms/strapi-client/presets'`] : [],
      [`import { $api } from '@/lib/api'`, ...(localized ? [`import { withLocaleFallback } from '@/lib/i18n/fallback'`] : [])],
      localized ? [`import type { Lang } from '../-queries'`] : [],
    ]),
  )
  out.push('')
  out.push(`export const ${camel}Queries = {`)
  if (localized) {
    out.push("  /** The default locale's version when it has none in `locale`. */")
    out.push('  get: ({ locale, defaultLocale }: Lang) =>')
    out.push('    withLocaleFallback(')
    out.push(
      `      (l) => $api.queryOptions('get', '${apiPath}', { params: { query: { ${preset ? `populate: ${preset}, ` : ''}locale: l } } }),`,
    )
    out.push('      locale,')
    out.push('      defaultLocale,')
    out.push('    ),')
  } else if (preset) {
    out.push(`  get: () => $api.queryOptions('get', '${apiPath}', { params: { query: { populate: ${preset} } } }),`)
  } else {
    out.push(`  get: () => $api.queryOptions('get', '${apiPath}'),`)
  }
  out.push('}')
  out.push('')
  return out.join('\n')
}

// ─── <plural>.index.tsx ───────────────────────────────────────────────────────

/** The localized routes' directory: `{-$locale}` is an optional language prefix (`/fr/articles`). */
export const LOCALE_DIR = '{-$locale}'
/** Route id of `path` under the language prefix: `/{-$locale}/articles`. */
const localeRouteId = (path: string) => `/${LOCALE_DIR}${path}`

export function indexRouteFile(plan: ScaffoldPlan): string {
  const { camel, pluralCamel, pluralPascal, pluralLabel, routePath, filters, itemVar, localized } = plan
  const search = `${pluralCamel}Search`
  const queries = `${camel}Queries`
  const params = ['page', ...filters.map((f) => f.attr)]
  const listArgs = [...params, ...(localized ? ['locale'] : [])]
  const optionsArg = (f: ScaffoldPlan['filters'][number]) => (f.target.localized ? 'locale' : '')
  const usesLocale = localized || filters.some((f) => f.target.localized)
  const out: string[] = []

  out.push('/**')
  out.push(` * ${pluralLabel} list: ${params.map((p) => `\`?${p}=\``).join(' and ')} (nuqs), in the page's language.`)
  out.push(' */')
  out.push(
    importBlock([
      [
        `import { useSuspenseQuery } from '@tanstack/react-query'`,
        `import { createFileRoute } from '@tanstack/react-router'`,
        `import { createSerializer, useQueryStates } from 'nuqs'`,
      ],
      [
        `import { ${filters.length ? 'CategoryFilter, ListPagination' : 'ListPagination'} } from '@/components/lists/list-controls'`,
        `import { ${usesLocale ? 'useLocale, useLocalizeHref' : 'useLocalizeHref'} } from '@/lib/i18n/queries'`,
        `import { sharedPage } from '@/lib/i18n/routing'`,
        `import { searchValidator } from '@/lib/search'`,
        ...(plan.coverField ? [`import { normalizeStrapiUrl } from '@/lib/utils/url'`] : []),
      ],
      [`import { ${[...(plan.slugField ? [`${camel}Path`] : []), queries, search].join(', ')} } from '../${plan.plural}/-queries'`],
    ]),
  )
  out.push('')
  out.push(`const serialize = createSerializer(${search})`)
  out.push(`// Wrapped in an arrow below: passed directly, the generic call leaves the`)
  out.push(`// route's search type as {} (inference inside createFileRoute's options).`)
  out.push(`const validate = searchValidator(${search})`)
  out.push('')
  out.push(`export const Route = createFileRoute('${localeRouteId(routePath)}/')({`)
  out.push('  validateSearch: (search: Record<string, unknown>) => validate(search),')
  out.push('  loaderDeps: ({ search }) => ({')
  out.push(`    page: search.page ?? ${search}.page.defaultValue,`)
  for (const f of filters) out.push(`    ${f.attr}: search.${f.attr} ?? null,`)
  out.push('  }),')
  out.push('  loader: async ({ context, deps }) => {')
  out.push(`    const { ${usesLocale ? 'queryClient, locale' : 'queryClient'} } = context`)
  const listCall = `${queries}.list(${localized ? '{ ...deps, locale }' : 'deps'})`
  if (filters.length) {
    out.push('    await Promise.all([')
    out.push(`      queryClient.ensureQueryData(${listCall}),`)
    for (const f of filters) out.push(`      queryClient.ensureQueryData(${queries}.${f.optionsFactory}(${optionsArg(f)})),`)
    out.push('    ])')
  } else {
    out.push(`    await queryClient.ensureQueryData(${listCall})`)
  }
  out.push(`    return sharedPage('${routePath}', context)`)
  out.push('  },')
  out.push('  head: ({ loaderData }) => ({')
  out.push('    links: loaderData?.links,')
  out.push(
    `    meta: [{ title: '${pluralLabel}' }, { name: 'description', content: 'Browse all ${pluralLabel.toLowerCase()}.' }],`,
  )
  out.push('  }),')
  out.push(`  component: ${pluralPascal}Page,`)
  out.push('})')
  out.push('')
  out.push(`function ${pluralPascal}Page() {`)
  out.push(`  const [{ ${params.join(', ')} }, setSearch] = useQueryStates(${search}, { history: 'push', scroll: true })`)
  if (usesLocale) out.push('  const { locale } = useLocale()')
  out.push('  const localize = useLocalizeHref()')
  out.push(`  const { data: ${pluralCamel}, meta } = useSuspenseQuery(${queries}.list({ ${listArgs.join(', ')} })).data`)
  for (const f of filters) {
    out.push(`  const ${f.optionsFactory} = useSuspenseQuery(${queries}.${f.optionsFactory}(${optionsArg(f)})).data.data`)
  }
  out.push('')
  out.push('  return (')
  out.push('    <div className="container mx-auto py-16">')
  out.push(`      <h1 className="text-4xl font-bold mb-8">${pluralLabel}</h1>`)
  for (const f of filters) {
    const options =
      f.labelField === 'name' && f.labelRequired && f.slugField === 'slug'
        ? f.optionsFactory
        : `${f.optionsFactory}.map((option) => ({ name: option.${f.labelField}${f.labelRequired ? '' : " ?? ''"}, slug: option.${f.slugField} }))`
    out.push('      <CategoryFilter')
    out.push(`        categories={${options}}`)
    out.push(`        value={${f.attr}}`)
    out.push(`        hrefFor={(value) => localize(serialize('${routePath}', { ${f.attr}: value }))}`)
    out.push(`        onSelect={(value) => void setSearch({ ${f.attr}: value, page: null })}`)
    out.push('      />')
  }
  out.push('')
  out.push(`      {${pluralCamel}.length === 0 ? (`)
  out.push(`        <p className="text-gray-600">No ${pluralLabel.toLowerCase()} found.</p>`)
  out.push('      ) : (')
  out.push('        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">')
  out.push(`          {${pluralCamel}.map((${itemVar}) => (`)
  out.push(`            <article key={${itemVar}.documentId} className="border rounded-lg overflow-hidden">`)
  if (plan.coverField) out.push(...imageLines(plan, itemVar, '              ', 'w-full h-48 object-cover'))
  out.push('              <div className="p-6">')
  for (const p of plan.listPopulate.filter((p) => p.fields)) {
    out.push(
      ...jsxAnd(
        '                ',
        `${itemVar}.${p.attr}`,
        `<span className="text-sm text-blue-600 font-medium">{${itemVar}.${p.attr}.${p.fields![0]}}</span>`,
      ),
    )
  }
  const slugRequired = Boolean(plan.slugField && plan.model.attributes[plan.slugField]?.required)
  const href = plan.slugField
    ? `localize(${camel}Path(${itemVar}.${plan.slugField}${slugRequired ? '' : " ?? ''"}))`
    : `localize(\`${routePath}/\${${itemVar}.documentId}\`)`
  out.push('                <h2 className="text-xl font-semibold mt-2 mb-3">')
  out.push(`                  <a href={${href}} className="hover:text-blue-600">`)
  out.push(`                    {${itemVar}.${plan.titleField ?? 'documentId'}}`)
  out.push('                  </a>')
  out.push('                </h2>')
  if (plan.excerptField) {
    const excerpt = `${itemVar}.${plan.excerptField}`
    out.push(...jsxAnd('                ', excerpt, `<p className="text-gray-600 text-sm">{${excerpt}}</p>`))
  }
  out.push('              </div>')
  out.push('            </article>')
  out.push('          ))}')
  out.push('        </div>')
  out.push('      )}')
  out.push('')
  out.push('      <ListPagination')
  out.push('        page={page}')
  out.push('        pageCount={meta.pagination.pageCount}')
  out.push(`        hrefFor={(p) => localize(serialize('${routePath}', { ${['page: p', ...filters.map((f) => f.attr)].join(', ')} }))}`)
  out.push('        onSelect={(p) => void setSearch({ page: p })}')
  out.push('      />')
  out.push('    </div>')
  out.push('  )')
  out.push('}')
  out.push('')
  return out.join('\n')
}

function imageLines(plan: ScaffoldPlan, v: string, indent: string, className: string): string[] {
  const field = `${v}.${plan.coverField}`
  const alt = plan.titleField
    ? `${field}.alternativeText ?? ${v}.${plan.titleField}${plan.titleRequired ? '' : " ?? ''"}`
    : `${field}.alternativeText ?? ''`
  return [
    `${indent}{${field} && (`,
    `${indent}  <img`,
    `${indent}    src={normalizeStrapiUrl(${field}.url)}`,
    `${indent}    alt={${alt}}`,
    `${indent}    className="${className}"`,
    `${indent}  />`,
    `${indent})}`,
  ]
}

// ─── detail: <plural>.$<name>Slug.tsx / $<name>Id.tsx, single: <name>.tsx ─────

/** File name under src/routes (in the language prefix's directory). */
export function detailRouteFileName(plan: ScaffoldPlan): string {
  return `${LOCALE_DIR}/${plan.kind === 'single' ? `${plan.name}.tsx` : `${plan.plural}.$${plan.param}.tsx`}`
}

export function detailRouteFile(plan: ScaffoldPlan): string {
  const { camel, pascal, label, pluralLabel, routePath, metadataField, titleField, excerptField, localized } = plan
  const v = plan.entryVar
  const queries = `${camel}Queries`
  const single = plan.kind === 'single'
  const bySlug = !single && Boolean(plan.slugField)
  const routeId = localeRouteId(single ? routePath : `${routePath}/$${plan.param}`)
  const preview = bySlug && Boolean(plan.previewKind)
  // Loader and component: the language (and preview state) of the page.
  const langArgs = { loader: 'langOf(context)', component: '{ locale, defaultLocale: config.defaultLocale }' }
  const call = (where: 'loader' | 'component') => {
    const param = where === 'loader' ? `params.${plan.param}` : plan.param
    const previewArg = preview ? (where === 'loader' ? ', context.preview' : ', usePreview()') : ''
    const locale = where === 'loader' ? 'context.locale' : 'locale'
    if (single) return `${queries}.get(${localized ? langArgs[where] : ''})`
    if (bySlug) return `${queries}.bySlug(${param}${localized ? `, ${langArgs[where]}` : ''}${previewArg})`
    return `${queries}.byId(${param}${localized ? `, ${locale}` : ''})`
  }
  // A localized document by slug: its language versions (switch, hreflang), and the fallback notice.
  const languages = localized && bySlug
  const langOfNeeded = localized && (single || bySlug)
  const component = single ? `${pascal}Page` : `${pascal}DetailPage`
  const usesDate = plan.detailFields.some((f) => f.type === 'date' || f.type === 'datetime' || f.type === 'timestamp')
  const out: string[] = []

  out.push('/**')
  out.push(single ? ` * ${label} (single type), in the page's language.` : ` * ${label} detail, in the page's language.`)
  out.push(' */')
  out.push(
    importBlock([
      [
        ...(bySlug ? [] : [`import { isStrapiError } from '@cms/strapi-client'`]),
        `import { useSuspenseQuery } from '@tanstack/react-query'`,
        `import { createFileRoute, ${single ? '' : 'Link, '}notFound } from '@tanstack/react-router'`,
      ],
      [
        ...(plan.previewKind && bySlug
          ? [`import { FallbackNotice, useContentLang } from '@/components/i18n/fallback-notice'`]
          : languages
            ? [`import { useContentLang } from '@/components/i18n/fallback-notice'`]
            : []),
        ...(localized ? [`import { useLocale } from '@/lib/i18n/queries'`] : []),
        ...(languages ? [`import { localizedDocument } from '@/lib/i18n/routing'`] : []),
        ...(preview ? [`import { usePreview } from '@/lib/preview/queries'`] : []),
        ...(usesDate ? [`import { formatDate } from '@/lib/utils/date'`] : []),
        ...(metadataField ? [`import { strapiMetadataToMeta } from '@/lib/utils/meta'`] : []),
        ...(plan.coverField ? [`import { normalizeStrapiUrl } from '@/lib/utils/url'`] : []),
      ],
      [
        ...(langOfNeeded ? [`import { langOf } from '../-page'`] : []),
        `import { ${languages ? `${camel}Path, ${queries}` : queries} } from '../${single ? plan.name : plan.plural}/-queries'`,
      ],
    ]),
  )
  out.push('')
  out.push(`export const Route = createFileRoute('${routeId}')({`)
  out.push(`  loader: async ({ context${single ? '' : ', params'} }) => {`)
  const loaderCall = call('loader')
  if (bySlug) {
    const line = `    const ${v} = (await context.queryClient.ensureQueryData(${loaderCall})).data[0]`
    if (line.length <= 120) out.push(line)
    else out.push(`    const response = await context.queryClient.ensureQueryData(${loaderCall})`, `    const ${v} = response.data[0]`)
    out.push(`    if (!${v}) throw notFound()`)
  } else {
    const line = `    const { data: ${v} } = await context.queryClient.ensureQueryData(${loaderCall}).catch(rethrowNotFound)`
    if (line.length <= 120) out.push(line)
    else {
      out.push(`    const { data: ${v} } = await context.queryClient`, `      .ensureQueryData(${loaderCall})`, '      .catch(rethrowNotFound)')
    }
  }
  const title = titleField ? `${v}.${titleField}` : `'${label}'`
  const spread = languages ? `, ...localizedDocument(${v}, ${camel}Path, context)` : ''
  if (metadataField) {
    out.push(`    return { metadata: ${v}.${metadataField}, title: ${title}${excerptField ? `, excerpt: ${v}.${excerptField}` : ''}${spread} }`)
  } else {
    out.push(`    return { title: ${title}${spread} }`)
  }
  out.push('  },')
  if (metadataField) {
    out.push('  head: ({ loaderData }) => ({')
    out.push('    meta: loaderData')
    out.push('      ? strapiMetadataToMeta(loaderData.metadata ?? undefined, {')
    out.push(`          defaultTitle: loaderData.title${plan.titleRequired || !titleField ? '' : ` ?? '${label}'`},`)
    if (excerptField) out.push('          defaultDescription: loaderData.excerpt ?? undefined,')
    out.push('        })')
    out.push(`      : [{ title: '${label} Not Found' }],`)
    if (languages) out.push('    links: loaderData?.links,')
    out.push('  }),')
  } else if (languages) {
    out.push(`  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.title ?? '${label} Not Found' }], links: loaderData?.links }),`)
  } else {
    out.push(`  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.title ?? '${label} Not Found' }] }),`)
  }
  out.push(`  component: ${component},`)
  out.push('  notFoundComponent: () => (')
  out.push('    <div className="container mx-auto py-16 text-center">')
  out.push(`      <h1 className="text-4xl font-bold mb-4">${label} Not Found</h1>`)
  if (!single) {
    out.push(`      <Link to="${localeRouteId(routePath)}" className="text-blue-600 hover:underline">`)
    out.push(`        Back to ${pluralLabel}`)
    out.push('      </Link>')
  }
  out.push('    </div>')
  out.push('  ),')
  out.push('})')
  out.push('')
  if (!bySlug) {
    out.push('/** A missing document is a 404 from Strapi: the route\'s notFound. */')
    out.push('function rethrowNotFound(error: unknown): never {')
    out.push('  if (isStrapiError(error) && error.error.status === 404) throw notFound()')
    out.push('  throw error')
    out.push('}')
    out.push('')
  }
  out.push(`function ${component}() {`)
  if (!single) out.push(`  const { ${plan.param} } = Route.useParams()`)
  if (localized) out.push(`  const { ${single || bySlug ? 'locale, config' : 'locale'} } = useLocale()`)
  if (bySlug) {
    out.push(`  const ${v} = useSuspenseQuery(${call('component')}).data.data[0]`)
    if (languages) out.push(`  const lang = useContentLang(${v})`)
    out.push(`  if (!${v}) return null`)
  } else {
    out.push(`  const ${v} = useSuspenseQuery(${call('component')}).data.data`)
  }
  out.push('')
  out.push('  return (')
  const fallbackNotice = Boolean(plan.previewKind && bySlug)
  if (fallbackNotice) {
    out.push('    <>')
    out.push(`      <FallbackNotice document={${v}} kind="${plan.previewKind}" />`)
  }
  const pad = fallbackNotice ? '  ' : ''
  out.push(`${pad}    <div${languages ? ' lang={lang}' : ''} className="container mx-auto py-16 max-w-3xl">`)
  for (const { attr, labelField } of plan.toOneLabels) {
    out.push(
      ...jsxAnd(`${pad}      `, `${v}.${attr}`, `<span className="text-sm text-blue-600 font-medium">{${v}.${attr}.${labelField}}</span>`),
    )
  }
  out.push(`${pad}      <h1 className="text-4xl font-bold mt-2 mb-4">{${titleField ? `${v}.${titleField}` : `'${label}'`}}</h1>`)
  if (plan.coverField) out.push(...imageLines(plan, v, `${pad}      `, 'w-full rounded-lg mb-8'))
  if (excerptField) {
    out.push(...jsxAnd(`${pad}      `, `${v}.${excerptField}`, `<p className="text-xl text-gray-600 mb-8">{${v}.${excerptField}}</p>`))
  }
  if (plan.detailFields.length) {
    out.push(`${pad}      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm mb-8">`)
    for (const field of plan.detailFields) out.push(...detailFieldLines(v, field).map((l) => pad + l))
    out.push(`${pad}      </dl>`)
  }
  for (const attr of plan.richTextFields) {
    out.push(`${pad}      {${v}.${attr} && (`)
    out.push(`${pad}        <div className="prose prose-lg max-w-none">`)
    out.push(`${pad}          {/* TODO: render ${attr} (rich text) */}`)
    out.push(`${pad}          <p className="text-gray-500 italic">Rich text content rendering not yet implemented.</p>`)
    out.push(`${pad}        </div>`)
    out.push(`${pad}      )}`)
  }
  out.push(`${pad}    </div>`)
  if (fallbackNotice) out.push('    </>')
  out.push('  )')
  out.push('}')
  out.push('')
  return out.join('\n')
}

function detailFieldLines(v: string, { attr, label, type }: DetailField): string[] {
  const value = `${v}.${attr}`
  const row = (shown: string) => [
    '          <>',
    `            <dt className="font-medium text-gray-500">${label}</dt>`,
    `            <dd>${shown}</dd>`,
    '          </>',
  ]
  if (type === 'boolean') {
    return [
      `        <dt className="font-medium text-gray-500">${label}</dt>`,
      `        <dd>{${value} ? 'Yes' : 'No'}</dd>`,
    ]
  }
  const numeric = ['integer', 'float', 'decimal'].includes(type)
  const shown = ['date', 'datetime', 'timestamp'].includes(type) ? `{formatDate(${value})}` : `{${value}}`
  return [`        {${value}${numeric ? ' != null' : ''} && (`, ...row(shown), '        )}']
}
