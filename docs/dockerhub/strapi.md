# strapi-tanstack-cms: Strapi

The CMS of [strapi-tanstack-cms](https://github.com/awbx/strapi-tanstack-cms), a type-safe template with **Strapi 5** for content and **TanStack Start** for the site. This image is Strapi with the template's content types, local plugins (form builder, auth extras, scheduled publishing, audit log, admin dashboard), site search indexing (Meilisearch) and the admin panel. The site is the companion image [`awbx/strapi-tanstack-cms-client`](https://hub.docker.com/r/awbx/strapi-tanstack-cms-client).

One image for every deployment: no URL or feature switch is built in. Everything below is read when the container starts. The admin panel works at the root of its host (`https://cms.example.com/admin`) and under a path prefix (`https://example.com/strapi/admin`, as the template's nginx serves it).

## Tags

| Tag | What |
| --- | --- |
| `latest` | The newest release |
| `X.Y.Z`, `X.Y` | A release; `X.Y` follows its patch releases |
| `edge` | The `main` branch |
| `sha-<7>` | One commit of `main` |

Platforms: `linux/amd64`, `linux/arm64`. Every image is signed with cosign (keyless) and carries SBOM and provenance attestations:

```sh
cosign verify awbx/strapi-tanstack-cms-strapi:latest \
  --certificate-identity-regexp '^https://github.com/awbx/strapi-tanstack-cms/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

## Ports and volumes

| | |
| --- | --- |
| Port | `1337` (HTTP; health check `GET /_health`) |
| `/app/apps/strapi/public/uploads` | Media Library files (local storage; not used with S3) |
| `/app/apps/strapi/form-files` | Form builder uploads, private (not used with `S3_BUCKET_FORM_FILES`) |
| `/app/apps/strapi/.tmp` | Temporary files (a tmpfs is enough) |

Runs as user `1001` with a read-only code tree: mount the directories above writable (and `/tmp`), and the root file system can be read-only.

## Environment

Required:

| Variable | Default | |
| --- | --- | --- |
| `APP_KEYS` | | Comma-separated keys (`openssl rand -base64 32` each) |
| `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `ENCRYPTION_KEY`, `JWT_SECRET` | | Secrets, 32 characters or more |
| `PUBLIC_URL` | | Strapi's public URL, with its prefix if any (`https://example.com/strapi`): links in emails, uploads, SSO callbacks |
| `DATABASE_CLIENT` | `sqlite` | `postgres` in production |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_NAME`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` | `localhost`, `5432`, `strapi`, `strapi`, `strapi` | Or `DATABASE_URL`; `DATABASE_SSL=true` for TLS |
| `CLIENT_URL` | `http://localhost:3000` | The site: email links, OAuth, preview, CORS |

Features (the same values on the client):

| Variable | Default | |
| --- | --- | --- |
| `CMS_FEATURES_AUTH` | off | Visitor accounts: `1`, `0`, or a list such as `password,magic-link,access-control,google` |
| `CMS_FEATURES_SEARCH` | on | Site search; needs `MEILISEARCH_HOST` and `MEILISEARCH_ADMIN_KEY` |
| `CMS_FEATURES_FORMS` | on | Form builder |
| `CMS_FEATURES_NEWSLETTER` | on | Newsletter with double opt-in |
| `CMS_FEATURES_CONSENT` | on | Cookie consent |
| `CMS_FEATURES_WORKFLOW_EXAMPLE` | off | The example request workflow (needs accounts) |
| `OIDC_ENABLED` | `false` | Admin sign-in with your organisation's SSO (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, ...) |

Other common settings:

| Variable | Default | |
| --- | --- | --- |
| `HOST`, `PORT` | `0.0.0.0`, `1337` | |
| `IS_PROXIED` | `false` | `true` behind a reverse proxy (client IPs, Secure cookies) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM` | unset | Email (magic links, confirmations, notifications) |
| `MEILISEARCH_HOST`, `MEILISEARCH_ADMIN_KEY`, `MEILISEARCH_INDEX` | unset, unset, `content` | Site search |
| `S3_BUCKET_UPLOADS`, `UPLOADS_PUBLIC_URL`, `AWS_*` | unset | Media on S3-compatible storage |
| `PREVIEW_SECRET` | unset | Draft preview (the client's value) |
| `CLIENT_REVALIDATE_URL`, `REVALIDATE_SECRET` | unset | Purge the site's page cache on publish |
| `CONTACT_TO_EMAIL` | unset | Contact form notifications |
| `STRAPI_MCP_ENABLED` | `false` | Strapi's MCP server |

Every setting is listed and explained in [`apps/strapi/.env.example`](https://github.com/awbx/strapi-tanstack-cms/blob/main/apps/strapi/.env.example) and the [guide](https://github.com/awbx/strapi-tanstack-cms/blob/main/docs/guide.md).

## Compose

The repository's [`docker-compose.yml`](https://github.com/awbx/strapi-tanstack-cms/blob/main/docker-compose.yml) runs the whole stack (Postgres, Strapi, the site, Meilisearch, nginx). In short:

```yaml
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_USER: strapi
      POSTGRES_PASSWORD: change-me
      POSTGRES_DB: strapi
    volumes:
      - data:/var/lib/postgresql/data

  strapi:
    image: awbx/strapi-tanstack-cms-strapi:latest
    environment:
      PUBLIC_URL: http://localhost:1337
      CLIENT_URL: http://localhost:3000
      DATABASE_CLIENT: postgres
      DATABASE_HOST: db
      DATABASE_NAME: strapi
      DATABASE_USERNAME: strapi
      DATABASE_PASSWORD: change-me
      APP_KEYS: ${APP_KEYS}
      API_TOKEN_SALT: ${API_TOKEN_SALT}
      ADMIN_JWT_SECRET: ${ADMIN_JWT_SECRET}
      TRANSFER_TOKEN_SALT: ${TRANSFER_TOKEN_SALT}
      ENCRYPTION_KEY: ${ENCRYPTION_KEY}
      JWT_SECRET: ${JWT_SECRET}
      CMS_FEATURES_SEARCH: "0"
    ports:
      - "1337:1337"
    volumes:
      - uploads:/app/apps/strapi/public/uploads
      - form-files:/app/apps/strapi/form-files
    depends_on:
      - db

volumes:
  data:
  uploads:
  form-files:
```

The admin is then at http://localhost:1337/admin.

## Links

- Source, issues and documentation: https://github.com/awbx/strapi-tanstack-cms
- Security reports: https://github.com/awbx/strapi-tanstack-cms/blob/main/SECURITY.md
- License: MIT
