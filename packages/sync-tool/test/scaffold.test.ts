/**
 * `cms-sync scaffold`: the plan derived from the schema, the templates, the
 * never-overwrite rule, and a golden check against the hand-written article
 * and event routes (same exports, query factories, keys, route options).
 */
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Model, readModels } from '../src/cms-types/model.js'
import { ROOT } from '../src/cms-types/paths.js'
import { formFile } from '../src/scaffold/form.js'
import { planFor, readPreviewKinds, scaffoldFiles, writeScaffold } from '../src/scaffold/index.js'
import { planScaffold } from '../src/scaffold/plan.js'

const CLIENT_SRC = path.join(ROOT, 'apps/client/src')
/** The localized routes' directory (an optional language prefix). */
const LOC = '{-$locale}'
const models = await readModels()
const previewKinds = await readPreviewKinds(CLIENT_SRC)
/** lib/strapi/documents.ts: the preset each preview kind's shared query populates with. */
const documentPresets = Object.fromEntries(
  [...(await fs.readFile(path.join(CLIENT_SRC, 'lib/strapi/documents.ts'), 'utf-8')).matchAll(/^ {2}(\w+): \(slug: string\b.*\bpopulate: \{ \.\.\.(\w+Populate)\b/gm)].map(
    (m) => [m[1], m[2]],
  ),
)

// ─── structure of a route module ──────────────────────────────────────────────

const all = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]).sort()
const block = (text: string, start: string) => {
  const at = text.indexOf(start)
  if (at < 0) return ''
  const end = text.indexOf('\n}', at)
  return text.slice(at, end)
}

function queriesShape(text: string) {
  return {
    exports: all(/^export (?:const|function|interface|type) (\w+)/gm, text),
    factories: all(/^ {2}(\w+): \(/gm, text),
    paths: [...new Set(all(/\$api\.queryOptions\('get', '([^']+)'/g, text))],
    search: all(/^ {2}(\w+): parseAs/gm, text),
    listParams: all(/^ {2}(\w+): /gm, block(text, 'ListParams {')),
    // Imported, or through the shared document query (lib/strapi/documents.ts).
    preset:
      /import \{ (\w+Populate) \} from '@cms\/strapi-client\/presets'/.exec(text)?.[1] ??
      documentPresets[/documentQueries\.(\w+)\(/.exec(text)?.[1] ?? ''],
    bySlug: /^ {2}bySlug: \(([^)]*)\) =>/m.exec(text)?.[1],
    preview: /inPreview\((.*), '(\w+)', slug, l, preview\)/.exec(text)?.[2],
    // The language: the page's, with the default one as fallback.
    fallback: /withLocaleFallback\(/.test(text),
    // The list factory only (up to the blank line before the next factory).
    listQueryKeys: all(/^ {10}(\w+): /gm, block(text, '  list: ').split('\n\n')[0]),
  }
}

function routeShape(text: string) {
  const route = block(text, 'export const Route = createFileRoute(')
  return {
    id: /createFileRoute\('([^']+)'\)/.exec(text)?.[1],
    options: all(/^ {2}(\w+): /gm, route),
    loaderDeps: all(/^ {4}(\w+): search\./gm, route),
    ensures: all(/ensureQueryData\((\w+)\./g, route).length,
    suspense: /useSuspenseQuery\(/.test(text),
    nuqs: /useQueryStates\(/.test(text),
    notFound: /throw notFound\(\)/.test(text),
    preview: (text.match(/usePreview\(\)|[ .]preview\)/g) ?? []).length,
    // Language: the loader's and component's, the language versions and the list's shared path.
    // Head links: straight from the loader, or through seoHead (lib/utils/meta) in the hand-written ones.
    lang: (text.match(/langOf\(context\)|useLocale\(\)|localizedDocument\(|sharedPage\(|links: loaderData\?\.links|languages: \{ links \}/g) ?? [])
      .map((m) => (m === 'languages: { links }' ? 'links: loaderData?.links' : m))
      .sort(),
  }
}

const read = (file: string) => fs.readFile(path.join(CLIENT_SRC, file), 'utf-8')

describe('golden: scaffolded article and event routes vs the hand-written ones', () => {
  /** In the hand-written routes, not generated: view helpers, related articles. */
  const HAND_EXTRAS = ['eventStatusColors', 'RELATED_ARTICLES_LIMIT']
  /** The article cards' byline and tag chips (manyToMany relations the scaffold does not populate; lib/strapi/article-cards.ts). */
  const HAND_POPULATE = ', ...BYLINE_AND_TAGS'

  /** Extra queries the hand-written detail loaders ensure: an article's related articles. */
  const HAND_DETAIL_ENSURES: Record<string, number> = { article: 1 }
  /**
   * In the generated -queries only: the filter options factory. The hand-written
   * lists share `categoryQueries.list()` from routes/-queries.ts instead.
   */
  const GENERATED_EXTRAS = { factories: ['categoryOptions'], paths: ['/categories'] }

  for (const [name, plural, param] of [
    ['article', 'articles', 'articleSlug'],
    ['event', 'events', 'eventSlug'],
  ] as const) {
    describe(name, () => {
      const files = new Map(scaffoldFiles(planFor(models, name, { previewKinds })).map((f) => [f.path, f.content]))

      it('generates the same files', () => {
        expect([...files.keys()].sort()).toEqual(
          [`routes/${plural}/-queries.ts`, `routes/${LOC}/${plural}.index.tsx`, `routes/${LOC}/${plural}.$${param}.tsx`].sort(),
        )
      })

      it('-queries.ts: same exports, factories, keys, URL state, preset', async () => {
        const hand = queriesShape(await read(`routes/${plural}/-queries.ts`))
        const gen = queriesShape(files.get(`routes/${plural}/-queries.ts`)!)
        expect(gen.exports).toEqual(hand.exports.filter((e) => !HAND_EXTRAS.includes(e)))
        // An article's related articles are hand-written, not scaffolded.
        const handFactories = hand.factories.filter((f) => f !== 'related')
        const handPaths = hand.paths.filter((p) => !p.endsWith('/related'))
        expect(gen.factories).toEqual([...handFactories, ...GENERATED_EXTRAS.factories].sort())
        expect(gen.paths).toEqual([...handPaths, ...GENERATED_EXTRAS.paths].sort())
        expect(gen.search).toEqual(hand.search)
        expect(gen.listParams).toEqual(hand.listParams)
        expect(hand.preset).toBeDefined()
        expect(gen.preset).toBe(hand.preset)
        expect(gen.bySlug).toBe(hand.bySlug)
        expect(gen.preview).toBe(hand.preview)
        expect(gen.fallback).toBe(hand.fallback)
        expect(gen.listQueryKeys).toEqual(hand.listQueryKeys)
      })

      it('list route: same id, options, loaderDeps, loader, nuqs', async () => {
        const hand = routeShape(await read(`routes/${LOC}/${plural}.index.tsx`))
        const gen = routeShape(files.get(`routes/${LOC}/${plural}.index.tsx`)!)
        expect(gen).toEqual(hand)
      })

      it('detail route: same id, options, notFound, suspense query', async () => {
        const hand = routeShape(await read(`routes/${LOC}/${plural}.$${param}.tsx`))
        const gen = routeShape(files.get(`routes/${LOC}/${plural}.$${param}.tsx`)!)
        expect(gen).toEqual({ ...hand, ensures: hand.ensures - (HAND_DETAIL_ENSURES[name] ?? 0) })
      })

      it('list query: same populate and filters as the hand-written one', async () => {
        const hand = (await read(`routes/${plural}/-queries.ts`)).replaceAll(HAND_POPULATE, '')
        const gen = files.get(`routes/${plural}/-queries.ts`)!
        const line = (text: string, key: string) => text.split('\n').find((l) => l.trim().startsWith(`${key}:`))
        for (const key of ['populate', 'filters', 'pagination']) expect(line(gen, key)).toBe(line(hand, key))
      })
    })
  }
})

describe('plan', () => {
  it('collection type with a uid: by slug, card fields without long text, filter on a to-one relation', () => {
    const plan = planFor(models, 'article')
    expect(plan).toMatchObject({
      kind: 'collection',
      apiPath: '/articles',
      slugField: 'slug',
      param: 'articleSlug',
      titleField: 'title',
      excerptField: 'excerpt',
      coverField: 'coverImage',
      metadataField: 'metadata',
      preset: 'articlePopulate',
      zodSchema: 'articleSchema',
      sort: 'publishedAt:desc',
    })
    // The deprecated free-text `author` is private: not a card field.
    expect(plan.cardFields).toEqual(['title', 'slug', 'excerpt', 'readingTime', 'publishedAt'])
    expect(plan.filters.map((f) => [f.attr, f.targetPath, f.labelField, f.slugField])).toEqual([
      ['category', '/categories', 'name', 'slug'],
    ])
  })

  it('accepts the singular, the plural or the uid', () => {
    expect(planFor(models, 'events').name).toBe('event')
    expect(planFor(models, 'api::event.event').name).toBe('event')
    expect(() => planFor(models, 'nope')).toThrow(/Unknown content type "nope"/)
    expect(() => planScaffold(models, models.find((m) => m.uid === 'sections.hero')!)).toThrow(/component/)
  })

  it('no slug: by documentId; no draft & publish: sorted by the title field', () => {
    const plan = planFor(models, 'shared-section')
    expect(plan).toMatchObject({ slugField: undefined, param: 'sharedSectionId' })
    const files = scaffoldFiles(plan).map((f) => f.path)
    expect(files).toContain(`routes/${LOC}/shared-sections.$sharedSectionId.tsx`)
    expect(scaffoldFiles(plan)[0].content).toContain("$api.queryOptions('get', '/shared-sections/{id}', {")
    // No draft & publish, not localized (the lead form, though it has no public read route): sorted by its title field, no locale.
    const lead = planFor(models, 'lead-form-submission')
    expect(lead.sort).toBe('email:asc')
    expect(scaffoldFiles(lead)[0].content).not.toContain('locale')
    expect(planFor(models, 'category').sort).toBe('name:asc')
  })

  it('preview: only the types the client wires into preview mode', () => {
    expect(previewKinds).toEqual(['page', 'article', 'event'])
    expect(planFor(models, 'article', { previewKinds }).previewKind).toBe('article')
    expect(planFor(models, 'article').previewKind).toBeUndefined()
    // Not in PreviewKind/documentQueries: bySlug on its own query, with the preset.
    const category = scaffoldFiles(planFor(models, 'category', { previewKinds }))
    expect(category[0].content).toContain('  bySlug: (slug: string, { locale, defaultLocale }: Lang) =>')
    expect(category[0].content).toContain("localizations: { fields: ['slug', 'locale'] } },")
    expect(category[0].content).not.toContain('inPreview')
    expect(category[2].content).not.toContain('usePreview')
  })

  it('single type: one route and a query factory, no list', () => {
    const files = scaffoldFiles(planFor(models, 'global'), { form: true })
    expect(files.map((f) => f.path)).toEqual(['routes/global/-queries.ts', `routes/${LOC}/global.tsx`, 'components/forms/global-form.tsx'])
    expect(files[0].content).toContain("(l) => $api.queryOptions('get', '/global', { params: { query: { populate: globalPopulate, locale: l } } }),")
    expect(files[1].content).toContain('.ensureQueryData(globalQueries.get(langOf(context)))')
    expect(files[1].content).toContain('useSuspenseQuery(globalQueries.get({ locale, defaultLocale: config.defaultLocale }))')
    expect(files[2].content).toContain("$api.useMutation('put', '/global'")
  })
})

describe('form', () => {
  /** A content type that does not exist in Strapi: every field kind. */
  const recipe: Model = {
    uid: 'api::recipe.recipe',
    kind: 'collectionType',
    name: 'recipe',
    singularName: 'recipe',
    pluralName: 'recipes',
    displayName: 'Recipe',
    localized: false,
    draftAndPublish: false,
    attributes: {
      title: { type: 'string', required: true },
      summary: { type: 'text' },
      body: { type: 'richtext' },
      servings: { type: 'integer', default: 2 },
      vegan: { type: 'boolean' },
      difficulty: { type: 'enumeration', enum: ['easy', 'hard'], required: true },
      contact: { type: 'email' },
      cookedAt: { type: 'datetime' },
      photo: { type: 'media', multiple: false, allowedTypes: ['images'] },
      gallery: { type: 'media', multiple: true },
      category: { type: 'relation', relation: 'manyToOne', target: 'api::category.category' },
      tags: { type: 'relation', relation: 'manyToMany', target: 'api::category.category' },
      seo: { type: 'component', component: 'meta.metadata', required: true },
      secret: { type: 'string', private: true },
    },
  }
  const text = formFile(planScaffold([...models, recipe], recipe))

  it('maps attribute types to the field components', () => {
    expect(text).toContain('<TextField control={form.control} name="title" label="Title" required />')
    expect(text).toContain('<TextareaField control={form.control} name="summary" label="Summary" />')
    expect(text).toContain('<TextareaField control={form.control} name="body" label="Body" />')
    expect(text).toContain('<NumberField control={form.control} name="servings" label="Servings" step={1} />')
    expect(text).toContain('<SwitchField control={form.control} name="vegan" label="Vegan" />')
    expect(text).toContain("options={[{ label: 'Easy', value: 'easy' }, { label: 'Hard', value: 'hard' }]}")
    expect(text).toContain('<TextField control={form.control} name="contact" label="Contact" type="email" />')
    expect(text).toContain('<TextField control={form.control} name="cookedAt" label="Cooked at" type="datetime-local" />')
    expect(text).toContain(`<OneFileField control={form.control} name="photo" label="Photo" acceptedTypes={['image/*']} />`)
    expect(text).toContain('<MultipleFileField control={form.control} name="gallery" label="Gallery" />')
    expect(text).toContain('{/* TODO: options for category (api::category.category)')
    expect(text).toContain('options={[]}')
    expect(text).not.toContain('secret')
  })

  it('picks the schema fields, swaps media for uploads and links them by id on submit', () => {
    expect(text).toContain('const recipeFormSchema = recipeSchema')
    expect(text).toMatch(/\.pick\(\{[^)]*title: true[^)]*seo: true/s)
    expect(text).not.toMatch(/\.pick\(\{[^)]*tags: true/s)
    expect(text).toContain('.extend({ photo: uploadedMediaSchema.nullable().optional(), gallery: z.array(uploadedMediaSchema).optional() })')
    expect(text).toContain("import { z } from 'zod'")
    expect(text).toContain('data: { ...values, photo: photo?.id, gallery: gallery?.map((file) => file.id) }')
    expect(text).toContain(' * - tags: manyToMany relation to api::category.category')
    expect(text).toContain('{/* TODO: seo (component meta.metadata) is required')
  })

  it('submits through $api.useMutation with Strapi errors and list invalidation', () => {
    expect(text).toContain("const save = $api.useMutation('post', '/recipes', { meta: { invalidates: [['get', '/recipes']] } })")
    expect(text).toContain('useTypedForm<RecipeFormInput, RecipeFormOutput>({')
    expect(text).toContain('resolver: standardSchemaResolver(recipeFormSchema),')
    expect(text).toContain('setStrapiErrors(form, error)')
    expect(text).toContain("defaultValues: { title: '', summary: '', body: '', servings: 2, vegan: false },")
    expect(text).not.toMatch(/\bany\b/)
  })
})

describe('writing', () => {
  it('never overwrites: the hand-written article routes are skipped', async () => {
    const results = await writeScaffold(scaffoldFiles(planFor(models, 'article'), { form: true }), CLIENT_SRC, { dryRun: true })
    expect(results).toEqual([
      { path: 'routes/articles/-queries.ts', status: 'skipped' },
      { path: `routes/${LOC}/articles.index.tsx`, status: 'skipped' },
      { path: `routes/${LOC}/articles.$articleSlug.tsx`, status: 'skipped' },
      { path: 'components/forms/article-form.tsx', status: 'would-create' },
    ])
  })

  it('writes new files into the output directory, then skips them', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cms-scaffold-out-'))
    try {
      const files = scaffoldFiles(planFor(models, 'category'), { form: true })
      expect((await writeScaffold(files, dir)).map((r) => r.status)).toEqual(['created', 'created', 'created', 'created'])
      await fs.writeFile(path.join(dir, `routes/${LOC}/categories.index.tsx`), '// edited\n')
      expect((await writeScaffold(files, dir)).map((r) => r.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped'])
      expect(await fs.readFile(path.join(dir, `routes/${LOC}/categories.index.tsx`), 'utf-8')).toBe('// edited\n')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
