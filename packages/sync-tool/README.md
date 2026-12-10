# CMS Sync Tool

Code generation from the Strapi schema for the TanStack Start client. One source of truth: the
content type and component `schema.json` files under `apps/strapi/src`, read by
`src/cms-types/model.ts`. Both commands generate from that model.

| Command (repo root) | Generates |
|---|---|
| `pnpm cms-types` | `@cms/strapi-client`: OpenAPI `paths`, the populate-aware `ContentTypes` map, populate presets (`pagePopulate`, …), zod schemas. See `docs/specs/strapi-auth-and-typed-api.md`. |
| `pnpm cms-sync` | Client component stubs and the `BlockManager`. |
| `pnpm cms-sync scaffold <content-type>` | Routes (and with `--form` a form) for one content type. |

Client types are not generated here: components derive them from `@cms/strapi-client`
(`apps/client/src/lib/strapi/types.ts`: `Page`, `Section`, `SectionOf<'sections.hero'>`, `Entity<uid>`).

## The schema model

`readModels()` returns one `Model` per content type (`api::article.article`) and component
(`sections.hero`): kind, names, category, `info.displayName`/`description`, i18n,
draft & publish, and the attributes as written in `schema.json` (relations, components,
dynamic zones, validations). `sectionUids()` is the set of components in the page's
(`api::page.page`) dynamic zone: what `Section` in the client can be.

## `cms-sync`

```bash
pnpm cms-sync            # or: pnpm --filter @cms/sync-tool run sync
pnpm cms-sync --dry-run  # read and report only
```

Writes:

- **Component stubs** (`src/generators/component-generator.ts`): `apps/client/src/components/{category}/{name}.tsx`,
  only when the file does not exist. Sections take `SectionOf<'<uid>'>`, other components `Entity<'<uid>'>`.
- **BlockManager** (`src/generators/registry-generator.ts`): `apps/client/src/components/block-manager.tsx`,
  overwritten. An exhaustive switch over `Section`, the `contentSections` union narrowed by `pagePopulate`:
  a section type that is not rendered is a compile error.

A section is a member of the page's dynamic zone, whatever its category.

Adding a section: create it in Strapi and add it to the page's `contentSections`, run `pnpm cms-types`
(types and `pagePopulate`), then `pnpm cms-sync` (stub and BlockManager case), then implement the stub.

## `cms-sync scaffold`

```bash
pnpm cms-sync scaffold <content-type> [--form] [--dry-run] [--out <client src dir>]
pnpm cms-sync scaffold article            # singular, plural or uid
pnpm cms-sync scaffold category --form
```

Writes new files only: a file that exists is skipped (and reported), never overwritten.
`--dry-run` prints the files it would create. The output follows the hand-written
`routes/articles/-queries.ts`, `routes/{-$locale}/articles.*` and the events ones (the reference; a test compares
them). The routes go under `routes/{-$locale}/`, the optional language prefix (`/articles`, `/fr/articles`):

| Content type | Files (under `apps/client/src`) |
|---|---|
| Collection type with a uid (or `slug`) field | `routes/<plural>/-queries.ts`, `routes/{-$locale}/<plural>.index.tsx`, `routes/{-$locale}/<plural>.$<name>Slug.tsx` |
| Collection type without one | the same, with `routes/{-$locale}/<plural>.$<name>Id.tsx` (by `documentId`) |
| Single type | `routes/<name>/-queries.ts` (`<name>Queries.get()`), `routes/{-$locale}/<name>.tsx` |
| `--form` | `components/forms/<name>-form.tsx` |

- **`-queries.ts`**: `<PLURAL>_PAGE_SIZE`, the list's URL state as nuqs parsers (`<plural>Search`: `page`, plus one
  `parseAsString` per to-one relation whose target has a slug, e.g. `category`), `<Name>ListParams`, and
  `<name>Queries` on `$api.queryOptions`: `list` asks only card fields (scalars, no rich text; `publishedAt` with
  draft & publish), populates the cover and the relations' label and slug, filters on the relation slugs;
  `bySlug` (or `byId`) uses the `<name>Populate` preset; `<relation>Options` lists a relation's labels and slugs
  for the filter; `<name>Path(slug)`, the detail's unprefixed path. A localized type (i18n on) queries in the page's
  language: `list({ ..., locale })`, `bySlug(slug, { locale, defaultLocale })` through `withLocaleFallback` (the
  default locale's version when it has none) with its `localizations` (the language switch, hreflang), the single
  type's `get({ locale, defaultLocale })`; the routes read the language from the root context (`langOf(context)`,
  `useLocale()`), the list returns `sharedPage()`'s links and the detail `localizedDocument()`'s, and links go
  through `useLocalizeHref()`. For a type the client already wires into preview mode (in `PreviewKind`,
  `lib/preview/preview.ts`, and `documentQueries`, `lib/strapi/documents.ts`: page, article, event), `bySlug(slug,
  { locale, defaultLocale }, preview)` runs the shared `documentQueries.<name>(slug, locale)` (which carries the
  preset) through `inPreview`, and the detail route passes the root context's `preview` (loader) and `usePreview()`
  (component) and shows the `FallbackNotice`, like the hand-written routes. Wiring a new type into preview edits those shared files and Strapi's `PREVIEW_PATHS`, which the scaffold
  never does.
- **List route**: `validateSearch` through `searchValidator`, `loaderDeps`, loader `ensureQueryData`, component
  `useQueryStates` + `useSuspenseQuery`, `CategoryFilter` per relation filter and `ListPagination` with real links.
- **Detail route**: loader `ensureQueryData`, `notFound()` when empty (a Strapi 404 for `byId` and single types),
  returns only what `head()` needs; `head()` from the `meta.metadata` component when the type has one
  (`strapiMetadataToMeta`), else the title; the component reads with `useSuspenseQuery`.
- **Form**: `<name>Schema` from `@cms/strapi-schemas` `.pick()`ed to the fields the form edits, media
  `.extend()`ed to uploads; `useTypedForm<Input, Output>` + `standardSchemaResolver`, `SuperForm`, and per attribute
  type: string/uid/email/date/datetime/time → `TextField`, text/richtext → `TextareaField`, integer/decimal/float →
  `NumberField`, boolean → `SwitchField`, enumeration → `SelectField`, media → `OneFileField`/`MultipleFileField`,
  to-one relation → `SelectField` with a TODO for its options. Components, dynamic zones and to-many relations are
  listed in a comment (kept in the schema with a TODO when required). Submits with
  `$api.useMutation('post', '/<plural>')` (`put` for a single type), media linked by id, Strapi errors onto the
  fields with `setStrapiErrors`, `meta.invalidates: [['get', '/<plural>']]`.

After scaffolding, `pnpm --filter client dev` (or `build`) regenerates `src/routeTree.gen.ts`.

## Tests

```bash
pnpm --filter @cms/sync-tool test
```

- `test/sync.test.ts`: the model (sections from the dynamic zone), the BlockManager byte for byte against the
  committed one, stub content.
- `test/scaffold.test.ts`: the plan and templates (a fake content type covering every field kind), never-overwrite,
  and a golden check of scaffolded `article` and `event` against the hand-written routes (exports, query factories
  and keys, URL state, route options).
- `test/typecheck.test.ts`: copies `apps/client` to a temp directory, replaces the article and event routes with
  scaffolded ones, scaffolds every other content type with `--form`, regenerates the route tree with TanStack's
  generator and runs the client's `tsc`: zero errors, no `any`. Needs `@cms/shared` and `@cms/strapi-schemas` built
  (the turbo `test` task does that).

## TypeScript versions

The package builds and typechecks with TypeScript 7 (`typescript-7`, an alias of `typescript@^7`). Its own
`typescript` dependency stays on 5.9: `openapi-typescript` (used by `cms-types`) has a `typescript ^5` peer and
calls the compiler API at run time, which TypeScript 7's package does not ship; pnpm resolves that peer from this
package's `typescript`. Nothing else here needs TypeScript at run time.

## File structure

```
sync-tool/
├── src/
│   ├── cli.ts                      # cms-sync: sync (default), scaffold
│   ├── types.ts                    # Component view of the model (stubs, BlockManager)
│   ├── cms-types/                  # pnpm cms-types pipeline; model.ts is the schema model
│   ├── generators/
│   │   ├── component-generator.ts  # Component stubs
│   │   └── registry-generator.ts   # BlockManager
│   ├── scaffold/
│   │   ├── plan.ts                 # What a content type's routes need, from the model
│   │   ├── routes.ts               # -queries.ts, list and detail route templates
│   │   ├── form.ts                 # Form template
│   │   └── index.ts                # Files, never-overwrite writer
│   └── utils/
│       └── naming.ts               # Naming conventions
├── test/
├── package.json
└── tsconfig.json
```
