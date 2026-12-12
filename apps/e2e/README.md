# @cms/e2e

Playwright end-to-end tests of the site with end-user auth switched on:

| Spec | What it checks |
| --- | --- |
| `auth-password.spec.ts` | Password sign-up, refused sign-in before confirmation, confirmation link from Mailpit, sign-in, `/account`, session survives a reload |
| `auth-magic-link.spec.ts` | Magic link sign-in with the link from Mailpit; the link works once |
| `auth-oidc.spec.ts` | "Continue with Microsoft / Google" against the `mock-oidc` service (discovery, JWKS, PKCE-checking token endpoint, a consent page the test fills in): the whole round trip in the browser, site → provider → callback → return page |
| `auth-phone.spec.ts` | Phone OTP sign-in with the code from Strapi's dev route, typed into the phone input (country picker, national number) |
| `auth-profile.spec.ts` | Sign-up, then the complete-profile stepper (validation, focus, steps in the URL, a reload on `?step=work` shows the saved answers server-rendered, review, Finish) lands on `/account` with a toast; "Skip for now" goes on to `nextUrl` and the account page offers to finish |
| `protected-redirect.spec.ts` | `_protected` pages redirect to `/auth/sign-in?nextUrl=...` and come back after sign-in |
| `roles.spec.ts` | Access control: `<Can>` on the account page and the `plugin::auth-extras.can` policy (401 signed out, 403 for a member, 200 once an admin makes the user a reviewer) |
| `content.spec.ts` | Home, an article and an event render on the server, hydrate, and navigate on the client with no console errors (browser locale and time zone differ from the server's on purpose) |
| `contact.spec.ts` | The contact form on `/contact`: browser-side validation, a message sent, the success message focused, and the team's email (with Reply-To the sender) in Mailpit |
| `consent.spec.ts` | Cookie banner on a first visit (server-rendered, no analytics script), Reject all persists across a reload, Customize → Analytics loads the provider at once (Playwright answers its script) and withdrawing removes it, the footer's Cookie settings reopens the dialog, a YouTube embed waits for marketing consent, `Sec-GPC: 1` shows no banner, French texts. The other specs start with a stored answer (`playwright.config.ts`) |
| `newsletter.spec.ts` | The footer newsletter form, the confirmation email in Mailpit (with `List-Unsubscribe` and `List-Unsubscribe-Post`), the confirm link to `/newsletter/confirmed`, then the unsubscribe link's confirm button to `/newsletter/unsubscribed`; a forged link lands on the error page |
| `rss.spec.ts` | `/rss.xml` and `/fr/rss.xml` parse as RSS 2.0 (self link, language, channel link) and list the seeded article of their language with link, guid, date, excerpt, author and cover; `/en/rss.xml` redirects, `/xx/rss.xml` is a 404; the head's feed link and the articles list's "RSS feed" link |
| `account-data.spec.ts` | "Your data": a new account downloads its data, then deletes itself; its password no longer signs in |
| `admin-login.spec.ts` | The admin's sign-in screens in the site's design: brand elements, axe in light and dark at 1440 and 390 px, a real sign-in (the alarm for a Strapi upgrade that changes their markup) |
| `cache.spec.ts` | The page cache: a visitor's page is served from memory the second time; a signed-in visitor's pages never are |
| `forms-api.spec.ts`, `forms-site.spec.ts`, `forms-admin.spec.ts` | The form builder: its public API per locale, the seeded forms and every field type on the site (embed, sitemap, axe), and building, publishing and exporting a form in the admin |
| `i18n.spec.ts`, `locale.spec.ts` | The site's own words in French (server-rendered, hydrated, auth pages included) and the language switch on the seeded French content |
| `images.spec.ts` | Uploaded images: `<picture>` with AVIF and WebP from `/api/image`, Strapi's file as the fallback |
| `redirects.spec.ts` | Redirects managed in Strapi, query string kept; a published slug change adds its own redirect |
| `search.spec.ts` | Site search over the seeded content, indexed into Meilisearch at boot |
| `security-headers.spec.ts` | The security headers and Content-Security-Policy, enforced, with the pages still working |
| `seo.spec.ts`, `structured-data.spec.ts` | `/sitemap.xml`, `/robots.txt`, and the JSON-LD and OpenGraph in a seeded article's and event's head |
| `shared-sections.spec.ts` | A shared section placed on two pages in both languages; one edit changes both |
| `tags-authors.spec.ts` | Author and tag pages linked from an article's byline and tags, in French too |
| `theme.spec.ts` | The theme switch: Light, Dark or System, the same server HTML for every theme, no flash |
| `workflow-example.spec.ts` | The example workflow (`CMS_FEATURES_WORKFLOW_EXAMPLE=1` in the stack): a request filed through the stepper, moved by staff through the admin API, followed live over Server-Sent Events |
| `a11y.spec.ts` | Accessibility (WCAG 2.2 AA): axe-core on the key pages, the open dialogs and the mobile menu, in the light and the dark theme, failing on serious or critical violations; the skip link, landmarks, focus in dialogs and menus, form errors, reduced motion and the ticker's pause button (README "Accessibility") |

OAuth sign-in is covered end to end by `auth-oidc.spec.ts` (against
`mock-oidc`, `apps/e2e/mock-oidc`); the Strapi integration tests also cover
the providers with a mocked server.

## Run

```sh
pnpm e2e                          # from the repository root
pnpm e2e tests/roles.spec.ts      # arguments go to `playwright test`
E2E_KEEP=1 pnpm e2e               # leave the stack running afterwards
E2E_LAYOUT=root pnpm e2e tests/admin-login.spec.ts tests/content.spec.ts tests/forms-site.spec.ts tests/search.spec.ts
```

Two layouts, the same images (nothing in them depends on where they are
served; see the guide, "Changing the domain = restart"):

| `E2E_LAYOUT` | Compose files | The browser opens | Strapi |
| --- | --- | --- | --- |
| `prefix` (default) | `docker-compose.e2e.yml` + `docker-compose.e2e.prefix.yml` | `http://localhost:8080`, through deploy/nginx | `http://localhost:8080/strapi` (admin at `/strapi/admin`), as in production |
| `root` | `docker-compose.e2e.yml` | `http://localhost:3000`, the client itself | `http://strapi:1337`, at the root of its own origin |

Needs Docker with Compose v2. `scripts/e2e.sh` builds and starts
`docker-compose.e2e.yml`, waits until every service is healthy, runs
Playwright in a container inside the stack, copies the HTML report to
`apps/e2e/playwright-report` (`pnpm --filter @cms/e2e exec playwright show-report`)
and removes the stack and its volumes. Nothing is published on the host.

A CI job can run the same script with its own compose project per run
(`E2E_PROJECT=cms-e2e-$CI_JOB_ID`, `E2E_RMI=1`), and with
`E2E_COMPOSE_OVERRIDE=<file>` for a compose file over
`docker-compose.e2e.yml` (its own image builds, for example).

## The stack

`docker-compose.e2e.yml` builds the production Dockerfiles, with
differences that never reach production:

- **Auth on.**
  `CMS_FEATURES_AUTH=password,magic-link,phone-otp,access-control,microsoft,google`
  overrides `FEATURES.auth` in `@cms/shared`
  (`packages/shared/src/features.ts`): password, magic link, phone OTP,
  access control, and sign-in with Microsoft and Google, whose issuers point
  at the `mock-oidc` service (`MICROSOFT_AUTHORITY`, `GOOGLE_ISSUER`). Strapi
  and the client both read it when they start (the client sends it to the
  browser in `/app-config`). Unset, `FEATURES` alone decides; the committed
  default stays off.
- **The example workflow on** for Strapi and the client: `CMS_FEATURES_WORKFLOW_EXAMPLE=1`.
- **Strapi is not in production mode.** `NODE_ENV=development` on a throwaway
  SQLite file, so the console SMS adapter and the dev OTP route
  (`AUTH_DEV_OTP=true`, `GET /api/auth/phone/dev/last-otp`) are allowed;
  both are refused under `NODE_ENV=production`. `E2E_ROUTES=true` mounts
  `GET /api/e2e/review-queue` (`apps/strapi/src/e2e.ts`), guarded by
  `can(leadSubmission, review)`, because no content type uses the policy yet.
  Email goes to Mailpit; the tests read it through Mailpit's HTTP API.

The role test promotes a user through Strapi's admin API (it registers the
first admin of the fresh database), as an editor would in the admin panel.

Playwright shares the proxy's network (`prefix`) or the client's (`root`),
so the browser opens `http://localhost:8080` or `http://localhost:3000`
(plain-http localhost: the session cookies are not `Secure`); Mailpit is
`http://mailpit:8025`.

## Against another stack

The tests only need URLs:

| Variable | Default |
| --- | --- |
| `E2E_BASE_URL` | `http://localhost:3000` (the client) |
| `E2E_STRAPI_URL` | `http://localhost:1337` |
| `E2E_MAILPIT_URL` | `http://localhost:8025` |
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | the Strapi admin the role test registers or signs in as |

Strapi must run with the e2e stack's `CMS_FEATURES_AUTH` (above), its
Microsoft and Google settings pointing at a `mock-oidc`, `AUTH_DEV_OTP=true`
and `E2E_ROUTES=true`, outside production, sending email to Mailpit, with
`CLIENT_URL` set to the client; the client must run with the same
`CMS_FEATURES_AUTH`.
The example workflow's spec also needs `CMS_FEATURES_WORKFLOW_EXAMPLE=1` on both.
Then:

```sh
pnpm --filter @cms/e2e exec playwright install chromium   # once
pnpm --filter @cms/e2e test:e2e
```
