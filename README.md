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

**With Docker** (Postgres, Strapi, the site and an nginx proxy on one origin), from the [published images](#docker-images):

```bash
cp .env.example .env      # fill the secrets: openssl rand -base64 32 for each
make up                   # pulls awbx/strapi-tanstack-cms-{strapi,client}
```

Changing the code? Build the images from your checkout instead: `make up-build` (`docker-compose.build.yml`).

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

Strapi and the site read them when they start (set the same values on both); nothing is built into the images, so a change needs a restart, not a rebuild. A feature that is off answers 404 on its pages and its code is never sent to browsers.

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
pnpm e2e               # end-to-end tests in Docker (Strapi under /strapi behind nginx;
                       # E2E_LAYOUT=root: Strapi at the root of its own origin)
```

Before a pull request, run `pnpm test`, `pnpm cms-types:check` and the end-to-end tests for what you changed.

## Docker images

Two images on Docker Hub, for `linux/amd64` and `linux/arm64`:

| Image | |
| --- | --- |
| [`awbx/strapi-tanstack-cms-strapi`](https://hub.docker.com/r/awbx/strapi-tanstack-cms-strapi) | Strapi with the admin panel, port 1337 |
| [`awbx/strapi-tanstack-cms-client`](https://hub.docker.com/r/awbx/strapi-tanstack-cms-client) | The site, port 3000 |

Each image runs in any deployment: no URL or switch is built in. They read their settings from the environment when they start:

- the site: `SITE_URL`, `STRAPI_INTERNAL_URL` (Strapi from the server), `STRAPI_PUBLIC_URL` (Strapi from browsers) and the `CMS_FEATURES_*` switches, which it sends to the browser at run time;
- Strapi: `PUBLIC_URL`, the database, the secrets, the switches and `OIDC_ENABLED`. The admin panel finds its own address in the browser, so it works at the root of a host (`https://cms.example.com/admin`) and under a prefix (`https://example.com/strapi/admin`, as the bundled nginx serves it).

The variables, their defaults, ports and volumes are on each image's Docker Hub page ([docs/dockerhub](docs/dockerhub)) and in the `.env.example` files.

Every image is signed with [cosign](https://docs.sigstore.dev/) (keyless, from this repository's GitHub Actions) and carries SBOM and provenance attestations. To check one before running it:

```bash
cosign verify awbx/strapi-tanstack-cms-strapi:0.1 \
  --certificate-identity-regexp '^https://github.com/awbx/strapi-tanstack-cms/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
docker buildx imagetools inspect awbx/strapi-tanstack-cms-strapi:0.1 --format '{{ json .SBOM }}'
```

To build them yourself: `make up-build`, or `docker build -f apps/strapi/Dockerfile .` and `docker build -f apps/client/Dockerfile .` from the repository root (no build arguments needed).

## Versions and images

Releases follow [semantic versioning](https://semver.org/) from 0.1.0 and are cut by [release-please](https://github.com/googleapis/release-please): it keeps a release pull request open with the next version, computed from the [Conventional Commits](https://www.conventionalcommits.org/) merged since the last release, and its [CHANGELOG.md](CHANGELOG.md) entry. Merging that pull request tags `vX.Y.Z`, creates the GitHub release and publishes the images. While the version is 0.x, a new feature or a breaking change raises the minor version (0.1 to 0.2) and a fix the patch version.

| Tag | Published | Follows |
| --- | --- | --- |
| `X.Y.Z` (e.g. `0.1.0`) | a release | nothing: one release |
| `X.Y` (e.g. `0.1`) | a release | the patch releases of 0.1 |
| `X` (from 1.0.0) | a release | the releases of a major version |
| `latest` | a release | the newest release |
| `edge` | every push to `main` | `main` (not a release) |
| `sha-<7>` | every push to `main` | nothing: one commit |

Pin a release in production (`CMS_IMAGE_TAG=0.1` in `.env` for compose follows the fixes of 0.1; `0.1.0` never changes), and read the changelog before moving to the next minor version.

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
