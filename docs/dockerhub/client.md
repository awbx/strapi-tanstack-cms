# strapi-tanstack-cms: site

The website of [strapi-tanstack-cms](https://github.com/awbx/strapi-tanstack-cms), a type-safe template with **Strapi 5** for content and **TanStack Start** (React, server-side rendering) for the site: pages built from sections, articles and events, several languages, site search, forms, visitor accounts, newsletter, cookie consent, SEO and a page cache. Its content comes from the companion image [`awbx/strapi-tanstack-cms-strapi`](https://hub.docker.com/r/awbx/strapi-tanstack-cms-strapi).

One image for every deployment: no URL or feature switch is built in. The server reads its environment when it starts and sends the browser what it needs (`/app-config`): a feature that is off answers 404 on its pages, shows nothing, and its code is never downloaded.

## Tags

| Tag | What |
| --- | --- |
| `latest` | The newest release |
| `X.Y.Z`, `X.Y` | A release; `X.Y` follows its patch releases |
| `edge` | The `main` branch |
| `sha-<7>` | One commit of `main` |

Platforms: `linux/amd64`, `linux/arm64`. Every image is signed with cosign (keyless) and carries SBOM and provenance attestations:

```sh
cosign verify awbx/strapi-tanstack-cms-client:latest \
  --certificate-identity-regexp '^https://github.com/awbx/strapi-tanstack-cms/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

## Ports and volumes

| | |
| --- | --- |
| Port | `3000` (HTTP; health check `GET /robots.txt`) |
| `/tmp` | Image variants cache (`IMAGE_CACHE_DIR`); a tmpfs is enough |

Runs as user `1001`; the root file system can be read-only. No volume is needed.

## Environment

| Variable | Default | |
| --- | --- | --- |
| `SITE_URL` | | **Required.** The site's public origin (`https://www.example.com`): canonical URLs, sitemap, feeds |
| `STRAPI_INTERNAL_URL` | | Strapi as this server reaches it (`http://strapi:1337`) |
| `STRAPI_PUBLIC_URL` | `http://localhost:1337` | Strapi as browsers reach it, with its prefix if any (`https://example.com/strapi`): media and file URLs |
| `SITE_INDEXING` | `false` | `true` on the production site only: robots.txt and pages allow search engines |
| `CMS_FEATURES_AUTH` | off | Visitor accounts: `1`, `0`, or a list such as `password,magic-link,access-control,google` (the same value as Strapi's) |
| `CMS_FEATURES_SEARCH` | on | Site search (`MEILISEARCH_HOST`, `MEILISEARCH_SEARCH_KEY`, `MEILISEARCH_INDEX`) |
| `CMS_FEATURES_FORMS` | on | Form builder pages, sections and embeds |
| `CMS_FEATURES_NEWSLETTER` | on | Newsletter sign-up |
| `CMS_FEATURES_CONSENT` | on | Cookie consent banner |
| `CMS_FEATURES_WORKFLOW_EXAMPLE` | off | The example request workflow |
| `PAGE_CACHE_TTL` | `60` | Seconds visitors' pages stay in memory; `0` off |
| `REVALIDATE_SECRET` | unset | Strapi's purge on publish (Strapi's value) |
| `PREVIEW_SECRET`, `STRAPI_PREVIEW_TOKEN` | unset | Draft preview from the Strapi admin |
| `PUBLIC_TURNSTILE_SITE_KEY` | unset | Cloudflare Turnstile on forms |
| `ANALYTICS_PROVIDER` | `none` | `plausible`, `umami` or `ga4`, loaded after consent (`ANALYTICS_DOMAIN`, `ANALYTICS_SITE_ID`, `ANALYTICS_SCRIPT_URL`) |
| `CONTENT_SECURITY_POLICY` | `enforce` | `report-only` or `off` |
| `IMAGE_SOURCES` | unset | More origins `/api/image` may resize (comma-separated) |
| `PUBLIC_SENTRY_DSN`, `SENTRY_DSN` | unset | Error tracking (Sentry or GlitchTip) |

Every setting is listed and explained in [`apps/client/.env.example`](https://github.com/awbx/strapi-tanstack-cms/blob/main/apps/client/.env.example) and the [guide](https://github.com/awbx/strapi-tanstack-cms/blob/main/docs/guide.md).

## Compose

Next to the Strapi image (see its page), for example:

```yaml
services:
  client:
    image: awbx/strapi-tanstack-cms-client:latest
    environment:
      SITE_URL: http://localhost:3000
      STRAPI_INTERNAL_URL: http://strapi:1337
      STRAPI_PUBLIC_URL: http://localhost:1337
      CMS_FEATURES_SEARCH: "0"
    ports:
      - "3000:3000"
    read_only: true
    tmpfs:
      - /tmp
    depends_on:
      - strapi
```

The repository's [`docker-compose.yml`](https://github.com/awbx/strapi-tanstack-cms/blob/main/docker-compose.yml) runs the whole stack behind one nginx origin (the site at `/`, Strapi under `/strapi`).

## Links

- Source, issues and documentation: https://github.com/awbx/strapi-tanstack-cms
- Security reports: https://github.com/awbx/strapi-tanstack-cms/blob/main/SECURITY.md
- License: MIT
