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

function collectionQueriesFile(plan: ScaffoldPlan): string {
  const { camel, pascal, pluralCamel, constPrefix, label, routePath, apiPath, preset, filters, previewKind } = plan
  const params = ['page', ...filters.map((f) => f.attr)]
  const detailRoute = `${routePath}/$${plan.param}`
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
        ...(previewKind
          ? [
              `import { inPreview } from '@/lib/preview/queries'`,
              `import type { PreviewState } from '@/lib/preview/preview'`,
              `import { documentQueries } from '@/lib/strapi/documents'`,
            ]
          : []),
      ],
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
  out.push('}')
  out.push('')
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
  out.push(`          pagination: { page, pageSize: ${constPrefix}_PAGE_SIZE },`)
  out.push('        },')
  out.push('      },')
  out.push('    }),')
  out.push('')
  if (plan.slugField && previewKind) {
    // The query of lib/strapi/documents.ts, shared with the preview's server-side fetch.
    out.push(`  /** In preview mode (\`preview\`), the draft or published version in the editor's locale. */`)
    out.push('  bySlug: (slug: string, preview: PreviewState | null = null) =>')
    out.push(
      `    inPreview($api.queryOptions('get', '${apiPath}', { params: { query: documentQueries.${previewKind}(slug) } }), '${previewKind}', slug, preview),`,
    )
  } else if (plan.slugField) {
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
    out.push('  byId: (documentId: string) =>')
    out.push(`    $api.queryOptions('get', '${apiPath}/{id}', {`)
    out.push(`      params: { path: { id: documentId }${preset ? `, query: { populate: ${preset} }` : ''} },`)
    out.push('    }),')
  }
  for (const f of filters) {
    out.push('')
    out.push(`  /** ${f.target.displayName ?? f.attr} ${f.labelField}s and ${f.slugField}s, for the list filter. */`)
    out.push(`  ${f.optionsFactory}: () =>`)
    out.push(`    $api.queryOptions('get', '${f.targetPath}', {`)
    out.push(
      `      params: { query: { fields: ${list([f.labelField, f.slugField])}, sort: ['${f.labelField}:asc'], pagination: { page: 1, pageSize: 100 } } },`,
    )
    out.push('    }),')
  }
  out.push('}')
  out.push('')
  return out.join('\n')
}

function singleQueriesFile(plan: ScaffoldPlan): string {
  const { camel, label, apiPath, preset } = plan
  const out: string[] = []
  out.push('/**')
  out.push(` * ${label} query factory (\`${plan.routePath}\`): the \`${plan.model.uid}\` single type.`)
  out.push(' */')
  out.push(
    importBlock([
      preset ? [`import { ${preset} } from '@cms/strapi-client/presets'`] : [],
      [`import { $api } from '@/lib/api'`],
    ]),
  )
  out.push('')
  out.push(`export const ${camel}Queries = {`)
  if (preset) {
    out.push(`  get: () => $api.queryOptions('get', '${apiPath}', { params: { query: { populate: ${preset} } } }),`)
  } else {
    out.push(`  get: () => $api.queryOptions('get', '${apiPath}'),`)
  }
  out.push('}')
  out.push('')
  return out.join('\n')
}

// ─── <plural>.index.tsx ───────────────────────────────────────────────────────

export function indexRouteFile(plan: ScaffoldPlan): string {
  const { camel, pluralCamel, pluralPascal, pluralLabel, routePath, filters, itemVar } = plan
  const search = `${pluralCamel}Search`
  const queries = `${camel}Queries`
  const params = ['page', ...filters.map((f) => f.attr)]
  const out: string[] = []

  out.push('/**')
  out.push(` * ${pluralLabel} list: ${params.map((p) => `\`?${p}=\``).join(' and ')} (nuqs).`)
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
        `import { searchValidator } from '@/lib/search'`,
        ...(plan.coverField ? [`import { normalizeStrapiUrl } from '@/lib/utils/url'`] : []),
      ],
      [`import { ${queries}, ${search} } from './${plan.plural}/-queries'`],
    ]),
  )
  out.push('')
  out.push(`const serialize = createSerializer(${search})`)
  out.push(`// Wrapped in an arrow below: passed directly, the generic call leaves the`)
  out.push(`// route's search type as {} (inference inside createFileRoute's options).`)
  out.push(`const validate = searchValidator(${search})`)
  out.push('')
  out.push(`export const Route = createFileRoute('${routePath}/')({`)
  out.push('  validateSearch: (search: Record<string, unknown>) => validate(search),')
  out.push('  loaderDeps: ({ search }) => ({')
  out.push(`    page: search.page ?? ${search}.page.defaultValue,`)
  for (const f of filters) out.push(`    ${f.attr}: search.${f.attr} ?? null,`)
  out.push('  }),')
  out.push('  loader: async ({ context: { queryClient }, deps }) => {')
  if (filters.length) {
    out.push('    await Promise.all([')
    out.push(`      queryClient.ensureQueryData(${queries}.list(deps)),`)
    for (const f of filters) out.push(`      queryClient.ensureQueryData(${queries}.${f.optionsFactory}()),`)
    out.push('    ])')
  } else {
    out.push(`    await queryClient.ensureQueryData(${queries}.list(deps))`)
  }
  out.push('  },')
  out.push('  head: () => ({')
  out.push(
    `    meta: [{ title: '${pluralLabel}' }, { name: 'description', content: 'Browse all ${pluralLabel.toLowerCase()}.' }],`,
  )
  out.push('  }),')
  out.push(`  component: ${pluralPascal}Page,`)
  out.push('})')
  out.push('')
  out.push(`function ${pluralPascal}Page() {`)
  out.push(`  const [{ ${params.join(', ')} }, setSearch] = useQueryStates(${search}, { history: 'push', scroll: true })`)
  out.push(`  const { data: ${pluralCamel}, meta } = useSuspenseQuery(${queries}.list({ ${params.join(', ')} })).data`)
  for (const f of filters) {
    out.push(`  const ${f.optionsFactory} = useSuspenseQuery(${queries}.${f.optionsFactory}()).data.data`)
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
    out.push(`        hrefFor={(value) => serialize('${routePath}', { ${f.attr}: value })}`)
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
  out.push('                <h2 className="text-xl font-semibold mt-2 mb-3">')
  out.push(`                  <a href={\`${routePath}/\${${itemVar}.${plan.slugField ?? 'documentId'}}\`} className="hover:text-blue-600">`)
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
  out.push(`        hrefFor={(p) => serialize('${routePath}', { ${['page: p', ...filters.map((f) => f.attr)].join(', ')} })}`)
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

/** File name under src/routes. */
export function detailRouteFileName(plan: ScaffoldPlan): string {
  return plan.kind === 'single' ? `${plan.name}.tsx` : `${plan.plural}.$${plan.param}.tsx`
}

export function detailRouteFile(plan: ScaffoldPlan): string {
  const { camel, pascal, label, pluralLabel, routePath, metadataField, titleField, excerptField } = plan
  const v = plan.entryVar
  const queries = `${camel}Queries`
  const single = plan.kind === 'single'
  const bySlug = !single && Boolean(plan.slugField)
  const routeId = single ? routePath : `${routePath}/$${plan.param}`
  const preview = bySlug && Boolean(plan.previewKind)
  const queryCall = single
    ? `${queries}.get()`
    : bySlug
      ? `${queries}.bySlug(${plan.param}${preview ? ', usePreview()' : ''})`
      : `${queries}.byId(${plan.param})`
  const loaderCall = single
    ? `${queries}.get()`
    : bySlug
      ? `${queries}.bySlug(params.${plan.param}${preview ? ', preview' : ''})`
      : `${queries}.byId(params.${plan.param})`
  const component = single ? `${pascal}Page` : `${pascal}DetailPage`
  const usesDate = plan.detailFields.some((f) => f.type === 'date' || f.type === 'datetime' || f.type === 'timestamp')
  const out: string[] = []

  out.push('/**')
  out.push(single ? ` * ${label} (single type).` : ` * ${label} detail.`)
  out.push(' */')
  out.push(
    importBlock([
      [
        ...(bySlug ? [] : [`import { isStrapiError } from '@cms/strapi-client'`]),
        `import { useSuspenseQuery } from '@tanstack/react-query'`,
        `import { createFileRoute, notFound } from '@tanstack/react-router'`,
      ],
      [
        ...(preview ? [`import { usePreview } from '@/lib/preview/queries'`] : []),
        ...(usesDate ? [`import { formatDate } from '@/lib/utils/date'`] : []),
        ...(metadataField ? [`import { strapiMetadataToMeta } from '@/lib/utils/meta'`] : []),
        ...(plan.coverField ? [`import { normalizeStrapiUrl } from '@/lib/utils/url'`] : []),
      ],
      [`import { ${queries} } from './${single ? plan.name : plan.plural}/-queries'`],
    ]),
  )
  out.push('')
  out.push(`export const Route = createFileRoute('${routeId}')({`)
  out.push(`  loader: async ({ context: { queryClient${preview ? ', preview' : ''} }${single ? '' : ', params'} }) => {`)
  if (bySlug) {
    const line = `    const ${v} = (await queryClient.ensureQueryData(${loaderCall})).data[0]`
    if (line.length <= 120) out.push(line)
    else out.push(`    const response = await queryClient.ensureQueryData(${loaderCall})`, `    const ${v} = response.data[0]`)
    out.push(`    if (!${v}) throw notFound()`)
  } else {
    const line = `    const { data: ${v} } = await queryClient.ensureQueryData(${loaderCall}).catch(rethrowNotFound)`
    if (line.length <= 120) out.push(line)
    else {
      out.push(`    const { data: ${v} } = await queryClient`, `      .ensureQueryData(${loaderCall})`, '      .catch(rethrowNotFound)')
    }
  }
  const title = titleField ? `${v}.${titleField}` : `'${label}'`
  if (metadataField) {
    out.push(`    return { metadata: ${v}.${metadataField}, title: ${title}${excerptField ? `, excerpt: ${v}.${excerptField}` : ''} }`)
  } else {
    out.push(`    return { title: ${title} }`)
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
    out.push('  }),')
  } else {
    out.push(`  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.title ?? '${label} Not Found' }] }),`)
  }
  out.push(`  component: ${component},`)
  out.push('  notFoundComponent: () => (')
  out.push('    <div className="container mx-auto py-16 text-center">')
  out.push(`      <h1 className="text-4xl font-bold mb-4">${label} Not Found</h1>`)
  if (!single) {
    out.push(`      <a href="${routePath}" className="text-blue-600 hover:underline">`)
    out.push(`        Back to ${pluralLabel}`)
    out.push('      </a>')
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
  if (bySlug) {
    out.push(`  const ${v} = useSuspenseQuery(${queryCall}).data.data[0]`)
    out.push(`  if (!${v}) return null`)
  } else {
    out.push(`  const ${v} = useSuspenseQuery(${queryCall}).data.data`)
  }
  out.push('')
  out.push('  return (')
  out.push('    <div className="container mx-auto py-16 max-w-3xl">')
  for (const { attr, labelField } of plan.toOneLabels) {
    out.push(...jsxAnd('      ', `${v}.${attr}`, `<span className="text-sm text-blue-600 font-medium">{${v}.${attr}.${labelField}}</span>`))
  }
  out.push(`      <h1 className="text-4xl font-bold mt-2 mb-4">{${titleField ? `${v}.${titleField}` : `'${label}'`}}</h1>`)
  if (plan.coverField) out.push(...imageLines(plan, v, '      ', 'w-full rounded-lg mb-8'))
  if (excerptField) {
    out.push(...jsxAnd('      ', `${v}.${excerptField}`, `<p className="text-xl text-gray-600 mb-8">{${v}.${excerptField}}</p>`))
  }
  if (plan.detailFields.length) {
    out.push('      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm mb-8">')
    for (const field of plan.detailFields) out.push(...detailFieldLines(v, field))
    out.push('      </dl>')
  }
  for (const attr of plan.richTextFields) {
    out.push(`      {${v}.${attr} && (`)
    out.push('        <div className="prose prose-lg max-w-none">')
    out.push(`          {/* TODO: render ${attr} (rich text) */}`)
    out.push('          <p className="text-gray-500 italic">Rich text content rendering not yet implemented.</p>')
    out.push('        </div>')
    out.push('      )}')
  }
  out.push('    </div>')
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
