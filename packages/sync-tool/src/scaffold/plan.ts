/**
 * What `cms-sync scaffold` derives from one content type of the schema.json
 * model: names, the slug and title fields, the list's card fields and
 * filters, the populate preset. The templates (routes.ts, form.ts) only print.
 */
import { populateOf } from '../cms-types/gen-presets.js'
import { schemaName } from '../cms-types/gen-zod.js'
import { type Attribute, type Model, camel, isManyRelation, isMorph } from '../cms-types/model.js'
import { humanize } from '../utils/naming.js'

/** A to-one relation the list can filter on: its target has a slug and a label field. */
export interface RelationFilter {
  /** Attribute (and URL search parameter): `category` */
  attr: string
  target: Model
  /** Target's REST path: `/categories` */
  targetPath: string
  /** Target's slug field: `slug` */
  slugField: string
  /** Target's label field: `name` */
  labelField: string
  labelRequired: boolean
  /** Factory in `<name>Queries` listing the target's labels and slugs: `categoryOptions` */
  optionsFactory: string
}

/** A field of the detail page (scalars only). */
export interface DetailField {
  attr: string
  label: string
  type: string
}

export interface ScaffoldPlan {
  model: Model
  kind: 'collection' | 'single'
  /** `article` (singularName) */
  name: string
  /** `articles` (pluralName; the REST path segment of a collection type) */
  plural: string
  /** `article`, `leadFormSubmission` */
  camel: string
  /** `Article` */
  pascal: string
  /** `articles` */
  pluralCamel: string
  /** `Articles` */
  pluralPascal: string
  /** `ARTICLES` */
  constPrefix: string
  /** `Article` */
  label: string
  /** `Articles` */
  pluralLabel: string
  /** REST path: `/articles` (collection) or `/global` (single) */
  apiPath: string
  /** URL path of the routes: `/articles`, `/global` */
  routePath: string
  /** The uid field (or a string field named `slug`): detail by slug, else by documentId */
  slugField?: string
  /** Route param: `articleSlug` or `articleId` */
  param: string
  /** Shown as the card and page title: the uid's targetField, else the first required string */
  titleField?: string
  titleRequired: boolean
  /** First `text` attribute: card excerpt and default meta description */
  excerptField?: string
  /** First single media attribute: card and page image */
  coverField?: string
  /** A single `meta.metadata` component: `head()` uses it */
  metadataField?: string
  /** `articlePopulate` from @cms/strapi-client/presets, if the type has one */
  preset?: string
  /**
   * The client's preview kind (`article`) when preview mode is wired for the
   * type (`PreviewKind` and `documentQueries` in apps/client): `bySlug` then
   * takes the preview state and goes through the shared document query.
   */
  previewKind?: string
  /** i18n on (`pluginOptions.i18n.localized`): queries in the page's language, the default one's as fallback */
  localized: boolean
  /** `articleSchema` from @cms/strapi-schemas */
  zodSchema: string
  /** The list query's `fields`: what a card shows, no long text */
  cardFields: string[]
  /** The list query's `populate`: the cover, to-one relations' labels */
  listPopulate: Array<{ attr: string; fields?: string[] }>
  filters: RelationFilter[]
  /** The list query's sort */
  sort: string
  /** Scalars the detail page lists (title, slug, excerpt and rich text aside) */
  detailFields: DetailField[]
  /** Rich text / blocks attributes: rendered as TODOs */
  richTextFields: string[]
  /** To-one relations (populated by the preset) with a label field: `{ attr, labelField }` */
  toOneLabels: Array<{ attr: string; labelField: string }>
  /** Loop variable for one entry in the list: `article` */
  itemVar: string
  /** Variable for the entry on its own page: `article` (`entry` where the name is a global: `global`) */
  entryVar: string
}

/** Names not to shadow with a local variable. */
const GLOBALS = new Set(['global', 'globalThis', 'window', 'document', 'self', 'process'])

const pascalCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Plain scalar types a card can show (no rich text, JSON, passwords). */
const CARD_TYPES = new Set([
  'string',
  'text',
  'uid',
  'email',
  'enumeration',
  'integer',
  'biginteger',
  'float',
  'decimal',
  'boolean',
  'date',
  'datetime',
  'time',
  'timestamp',
])


export function findContentType(models: Model[], ref: string): Model | undefined {
  return models.find(
    (m) => m.kind !== 'component' && (m.uid === ref || m.singularName === ref || m.pluralName === ref),
  )
}

export function slugFieldOf(model: Model): string | undefined {
  const entries = Object.entries(model.attributes)
  return (
    entries.find(([, a]) => a.type === 'uid')?.[0] ??
    entries.find(([name, a]) => name === 'slug' && a.type === 'string')?.[0]
  )
}

export function titleFieldOf(model: Model): string | undefined {
  const entries = Object.entries(model.attributes).filter(([, a]) => !a.private)
  const uid = entries.find(([, a]) => a.type === 'uid')?.[1]
  const target = typeof uid?.targetField === 'string' ? uid.targetField : undefined
  if (target && model.attributes[target]) return target
  return (
    entries.find(([, a]) => a.type === 'string' && a.required)?.[0] ??
    entries.find(([, a]) => a.type === 'string')?.[0]
  )
}

const isToOne = (a: Attribute) =>
  a.type === 'relation' && !isMorph(a) && !isManyRelation(a) && (a.relation === 'manyToOne' || a.relation === 'oneToOne')

export function presetName(model: Model, models: Model[]): string | undefined {
  const byUid = new Map(models.map((m) => [m.uid, m]))
  return Object.keys(populateOf(model, byUid, 0)).length ? `${camel(model.name)}Populate` : undefined
}

export interface PlanOptions {
  /** Content types the client's preview mode loads (see readPreviewKinds) */
  previewKinds?: readonly string[]
}

export function planScaffold(models: Model[], model: Model, { previewKinds = [] }: PlanOptions = {}): ScaffoldPlan {
  if (model.kind === 'component') throw new Error(`${model.uid} is a component, not a content type`)
  const byUid = new Map(models.map((m) => [m.uid, m]))
  const attrs = Object.entries(model.attributes).filter(([, a]) => !a.private)

  const name = model.singularName ?? model.name
  const plural = model.pluralName ?? `${name}s`
  const kind = model.kind === 'singleType' ? 'single' : 'collection'
  const camelName = camel(name)
  const pluralCamel = camel(plural)
  const slugField = kind === 'collection' ? slugFieldOf(model) : undefined
  const titleField = titleFieldOf(model)
  const excerptField = attrs.find(([, a]) => a.type === 'text')?.[0]
  const coverField = attrs.find(([, a]) => a.type === 'media' && !a.multiple)?.[0]
  const metadataField = attrs.find(
    ([, a]) => a.type === 'component' && a.component === 'meta.metadata' && !a.repeatable,
  )?.[0]

  const filters: RelationFilter[] = []
  const toOneLabels: ScaffoldPlan['toOneLabels'] = []
  const listPopulate: ScaffoldPlan['listPopulate'] = []
  if (coverField) listPopulate.push({ attr: coverField })
  for (const [attr, a] of attrs) {
    if (!isToOne(a) || !a.target) continue
    const target = byUid.get(a.target)
    if (!target || target.kind !== 'collectionType') continue
    const labelField = titleFieldOf(target)
    if (!labelField) continue
    toOneLabels.push({ attr, labelField })
    const targetSlug = slugFieldOf(target)
    listPopulate.push({ attr, fields: targetSlug ? [labelField, targetSlug] : [labelField] })
    if (kind === 'collection' && targetSlug) {
      filters.push({
        attr,
        target,
        targetPath: `/${target.pluralName}`,
        slugField: targetSlug,
        labelField,
        labelRequired: Boolean(target.attributes[labelField]?.required),
        optionsFactory: `${camel(attr)}Options`,
      })
    }
  }

  const cardFields = attrs.filter(([, a]) => CARD_TYPES.has(a.type)).map(([n]) => n)
  if (model.draftAndPublish) cardFields.push('publishedAt')

  const sort = model.draftAndPublish
    ? 'publishedAt:desc'
    : titleField
      ? `${titleField}:asc`
      : 'createdAt:desc'

  const shown = new Set([titleField, slugField, excerptField].filter(Boolean))
  const detailFields = attrs
    .filter(([n, a]) => CARD_TYPES.has(a.type) && !shown.has(n))
    .map(([attr, a]) => ({ attr, label: humanize(attr), type: a.type }))
  const richTextFields = attrs.filter(([, a]) => a.type === 'richtext' || a.type === 'blocks').map(([n]) => n)

  const filterNames = new Set(filters.map((f) => f.attr))
  const entryVar = GLOBALS.has(camelName) ? 'entry' : camelName
  const itemVar = camelName === pluralCamel || filterNames.has(camelName) || GLOBALS.has(camelName) ? 'entry' : camelName

  return {
    model,
    kind,
    name,
    plural,
    camel: camelName,
    pascal: pascalCase(camelName),
    pluralCamel,
    pluralPascal: pascalCase(pluralCamel),
    constPrefix: plural.replace(/-/g, '_').toUpperCase(),
    label: model.displayName ?? humanize(name),
    pluralLabel: humanize(plural),
    apiPath: kind === 'single' ? `/${name}` : `/${plural}`,
    routePath: kind === 'single' ? `/${name}` : `/${plural}`,
    slugField,
    param: `${camelName}${slugField ? 'Slug' : 'Id'}`,
    titleField,
    titleRequired: Boolean(titleField && model.attributes[titleField]?.required),
    excerptField,
    coverField,
    metadataField,
    preset: presetName(model, models),
    localized: model.localized,
    previewKind: slugField && previewKinds.includes(camelName) ? camelName : undefined,
    zodSchema: schemaName(model),
    cardFields,
    listPopulate,
    filters,
    sort,
    detailFields,
    richTextFields,
    toOneLabels,
    itemVar,
    entryVar,
  }
}

