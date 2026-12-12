# strapi-tanstack-cms

A type-safe CMS template: **Strapi 5** for content and **TanStack Start** (React, SSR) for the site, in one pnpm monorepo. Types flow from Strapi's schemas to the frontend, so pages, sections and API calls are checked end to end.

It is meant as a starting point for content sites that need more than pages: accounts, forms, search, several languages, editorial workflow and a production deploy.

## Features

**Content and editing**
- Pages built from sections (dynamic zones), with sections that can be shared across pages
- Articles, events, categories, tags and authors; related articles
- Rich text (Tiptap) with clean paste from Word
- Draft preview in the Strapi admin, scheduled publish and unpublish
- Redirects manager (301, 302, 410), with automatic redirects when a slug changes
- Images served as AVIF/WebP at the right size, cropped around the editor's focal point

**Site**
- Server-side rendering with a page cache, purged when content is published
- Several languages (Strapi i18n), translated interface (English and French), language switch
- Site search (Meilisearch)
- SEO: meta tags, JSON-LD, sitemap, RSS feeds, robots
- Light, dark and system theme
- Accessibility checked with axe in end-to-end tests

**Forms**
- Form builder in the Strapi admin: every common field type, steps, conditions, calculations, validation rules and regex with custom messages per language
- Versions and scheduled publishing; forms on their own page, inside any page, or embedded on other sites
- Submissions table with filters, exports (CSV, XLSX), notes and statistics; signed webhooks; private file uploads
- Forms are JSON Schema plus a UI schema, so other frontends can render them ([format](packages/forms/SPEC.md))

**Accounts and privacy**
- Sign-in with password, email link, phone code, or Microsoft, Google and any OpenID Connect provider
- Roles and access control; profile completion
- Newsletter with double opt-in and provider sync (Brevo, Listmonk, Mailchimp, Resend)
- Cookie consent with consent-gated analytics (Plausible, Umami, GA4)
- Personal data export and deletion, retention jobs, an admin audit log
- Admin sign-in with your organisation's SSO

Every optional feature can be turned off with a switch (see [Configuration](#configuration)).

## Stack

| Part | Technology |
| --- | --- |
| CMS | Strapi 5.66 (Postgres, or SQLite for local work) |
| Site | TanStack Start, React, TanStack Query, Tailwind CSS, shadcn/ui |
| Types | OpenAPI generated from Strapi, zod schemas, a typed API client |
| Search | Meilisearch |
| Tests | Node test runner, Vitest, Playwright (end to end, in Docker) |
| Build | pnpm workspaces, Turborepo, Docker |

## Quick start

<!-- create-cli:begin -->
### Create a project

```bash
pnpm create strapi-tanstack-cms my-site    # or: npm create strapi-tanstack-cms@latest my-site
```

It asks which features to keep (the others are switched off, the example workflow is removed), the languages, the site's name and brand colour, then copies the template, writes the `.env` files with new secrets, installs and makes the first commit. Every question has a flag (`--yes` takes the defaults): see [create-strapi-tanstack-cms](packages/create-strapi-tanstack-cms/README.md).

### From a clone
<!-- create-cli:end -->

Requirements: Node.js 22+, pnpm 12 (pinned in `package.json`), and Docker for the full stack.

**With Docker** (Postgres, Strapi, the site and an nginx proxy on one origin):

```bash
cp .env.example .env      # fill the secrets: openssl rand -base64 32 for each
make up
```

| What | URL |
| --- | --- |
| Site | http://localhost |
| Strapi admin | http://localhost/strapi/admin |

**Without Docker** (Strapi on SQLite, the site with hot reload):

```bash
pnpm install
cp apps/strapi/.env.example apps/strapi/.env    # fill the secrets
cp apps/client/.env.example apps/client/.env
pnpm dev
```

The site runs on http://localhost:3000 and the admin on http://localhost:1337/admin. Strapi seeds example content in English and French on first start (the languages are listed in `apps/strapi/data/locales.json`).

## Configuration

Settings come from environment variables; each `.env.example` lists and explains them. Optional features have a switch in [`packages/shared/src/features.ts`](packages/shared/src/features.ts), overridable without code changes:

| Variable | Feature |
| --- | --- |
| `CMS_FEATURES_AUTH` | Accounts: `1`, `0`, or a list such as `password,magic-link,access-control` |
| `CMS_FEATURES_SEARCH` | Site search |
| `CMS_FEATURES_FORMS` | Form builder |
| `CMS_FEATURES_NEWSLETTER` | Newsletter |
| `CMS_FEATURES_CONSENT` | Cookie consent |
| `CMS_FEATURES_WORKFLOW_EXAMPLE` | The example request workflow (remove it with `pnpm workflow-example:remove`) |

The site reads these switches at build time, Strapi at start.

## Project structure

```
apps/
  strapi/        Strapi: content types, local plugins (forms, auth-extras, publish-schedule, audit-log, ...)
  client/        The site (TanStack Start)
  e2e/           Playwright tests, run against the whole stack in Docker
packages/
  shared/        Feature switches and code shared by Strapi and the site
  forms/         Form definitions: validation, conditions, calculations (framework-free)
  strapi-schemas/ zod schemas of the API
  strapi-client/ Typed API client, generated from Strapi's OpenAPI
  sync-tool/     Generates types, populate presets and section components from Strapi
deploy/          nginx config
```

## Development

```bash
pnpm dev               # Strapi and the site
pnpm cms-types         # regenerate API types after changing a content type
pnpm cms-sync          # generate components for new sections
pnpm test              # all unit and integration tests
pnpm e2e               # end-to-end tests in Docker
```

Before a pull request, run `pnpm test`, `pnpm cms-types:check` and the end-to-end tests for what you changed.

## Deployment

The stack is plain Docker images (one for Strapi, one for the site), so it runs on any host or Kubernetes cluster. You need Postgres, S3-compatible storage for uploads, SMTP for emails and, if search is on, Meilisearch.

## Documentation

- [Guide](docs/guide.md): every feature in detail, with its settings, admin usage and how it works
- [Form format](packages/forms/SPEC.md): the form definition, field types and API
- [Sync tool](packages/sync-tool/README.md): type and component generation
- [End-to-end tests](apps/e2e/README.md)

## Security

Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE), Abdelhadi Sabani.
