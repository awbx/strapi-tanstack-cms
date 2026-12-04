# CMS Sync Tool

Code generation from the Strapi schema for the TanStack Start client. Two commands:

| Command (repo root) | Generates |
|---|---|
| `pnpm cms-types` | `@cms/strapi-client`: OpenAPI `paths`, the populate-aware `ContentTypes` map, populate presets (`pagePopulate`, …), zod schemas. See `docs/specs/strapi-auth-and-typed-api.md`. |
| `pnpm cms-sync` | Client component stubs and the `BlockManager`. |

Client types are not generated here: components derive them from `@cms/strapi-client`
(`apps/client/src/lib/strapi/types.ts`: `Page`, `Section`, `SectionOf<'sections.hero'>`, `Entity<uid>`).

## `cms-sync`

```bash
pnpm cms-sync            # or: pnpm --filter @cms/sync-tool run sync
pnpm cms-sync --dry-run  # parse and report only
```

Reads `apps/strapi/types/generated/components.d.ts` (TypeScript compiler API) and writes:

- **Component stubs** (`src/generators/component-generator.ts`): `apps/client/src/components/{category}/{name}.tsx`,
  only when the file does not exist. Sections take `SectionOf<'<uid>'>`, other components `Entity<'<uid>'>`.
- **BlockManager** (`src/generators/registry-generator.ts`): `apps/client/src/components/block-manager.tsx`,
  overwritten. An exhaustive switch over `Section`, the `contentSections` union narrowed by `pagePopulate`:
  a section type that is not rendered is a compile error.

Adding a section: create it in Strapi, run `pnpm cms-types` (types and `pagePopulate`), then `pnpm cms-sync`
(stub and BlockManager case), then implement the stub.

## Component categories

- **sections/**: page-level components (in the BlockManager)
- **elements/**: reusable building blocks
- **links/**: link and button components
- **layout/**: navbar, footer
- **meta/**: SEO metadata

## File structure

```
sync-tool/
├── src/
│   ├── cli.ts                      # cms-sync entry point
│   ├── types.ts                    # Parsed component schema types
│   ├── parser/
│   │   └── typescript-parser.ts    # AST parser
│   ├── generators/
│   │   ├── component-generator.ts  # Component stubs
│   │   └── registry-generator.ts   # BlockManager
│   ├── cms-types/                  # pnpm cms-types pipeline
│   └── utils/
│       └── naming.ts               # Naming conventions
├── package.json
└── tsconfig.json
```
