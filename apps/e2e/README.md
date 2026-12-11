# @cms/e2e

Playwright end-to-end tests of the site with end-user auth switched on:

| Spec | What it checks |
| --- | --- |
| `auth-password.spec.ts` | Password sign-up, refused sign-in before confirmation, confirmation link from Mailpit, sign-in, `/account`, session survives a reload |
| `auth-magic-link.spec.ts` | Magic link sign-in with the link from Mailpit; the link works once |
| `auth-phone.spec.ts` | Phone OTP sign-in with the code from Strapi's dev route, typed into the phone input (country picker, national number) |
| `auth-profile.spec.ts` | Sign-up, then the complete-profile stepper (validation, focus, steps in the URL, a reload on `?step=work` shows the saved answers server-rendered, review, Finish) lands on `/account` with a toast; "Skip for now" goes on to `nextUrl` and the account page offers to finish |
| `protected-redirect.spec.ts` | `_protected` pages redirect to `/auth/sign-in?nextUrl=...` and come back after sign-in |
| `roles.spec.ts` | Access control: `<Can>` on the account page and the `plugin::auth-extras.can` policy (401 signed out, 403 for a member, 200 once an admin makes the user a reviewer) |
| `content.spec.ts` | Home, an article and an event render on the server, hydrate, and navigate on the client with no console errors (browser locale and time zone differ from the server's on purpose) |
| `contact.spec.ts` | The contact form on `/contact`: browser-side validation, a message sent, the success message focused, and the team's email (with Reply-To the sender) in Mailpit |
| `consent.spec.ts` | Cookie banner on a first visit (server-rendered, no analytics script), Reject all persists across a reload, Customize → Analytics loads the provider at once (Playwright answers its script) and withdrawing removes it, the footer's Cookie settings reopens the dialog, a YouTube embed waits for marketing consent, `Sec-GPC: 1` shows no banner, French texts. The other specs start with a stored answer (`playwright.config.ts`) |
| `newsletter.spec.ts` | The footer newsletter form, the confirmation email in Mailpit (with `List-Unsubscribe` and `List-Unsubscribe-Post`), the confirm link to `/newsletter/confirmed`, then the unsubscribe link's confirm button to `/newsletter/unsubscribed`; a forged link lands on the error page |
| `rss.spec.ts` | `/rss.xml` and `/fr/rss.xml` parse as RSS 2.0 (self link, language, channel link) and list the seeded article of their language with link, guid, date, excerpt, author and cover; `/en/rss.xml` redirects, `/xx/rss.xml` is a 404; the head's feed link and the articles list's "RSS feed" link |
| `a11y.spec.ts` | Accessibility (WCAG 2.2 AA): axe-core on the key pages, the open dialogs and the mobile menu, in the light and the dark theme, failing on serious or critical violations; the skip link, landmarks, focus in dialogs and menus, form errors, reduced motion and the ticker's pause button (README "Accessibility") |

OAuth is not covered here; the Strapi integration tests cover it with a mocked provider.

## Run

```sh
pnpm e2e                          # from the repository root
pnpm e2e tests/roles.spec.ts      # arguments go to `playwright test`
E2E_KEEP=1 pnpm e2e               # leave the stack running afterwards
```

Needs Docker with Compose v2. `scripts/e2e.sh` builds and starts
`docker-compose.e2e.yml`, waits until every service is healthy, runs
Playwright in a container inside the stack, copies the HTML report to
`apps/e2e/playwright-report` (`pnpm --filter @cms/e2e exec playwright show-report`)
and removes the stack and its volumes. Nothing is published on the host.

CI runs the same script in the `e2e` job of `.forgejo/workflows/ci.yml`, on
pull requests and on pushes to main (the images job waits for it).

## The stack

`docker-compose.e2e.yml` builds the production Dockerfiles, with two
differences that never reach production:

- **Auth on.** `CMS_FEATURES_AUTH=1` overrides `FEATURES.auth` in
  `@cms/shared` (`packages/shared/src/features.ts`): auth on with password,
  magic link, phone OTP and access control. Strapi reads it at boot; the
  client inlines it at build time (`define` in `apps/client/vite.config.ts`,
  build arg `CMS_FEATURES_AUTH` of `apps/client/Dockerfile`), so both get it.
  Unset (production), `FEATURES` alone decides; the committed default stays off.
- **Strapi is not in production mode.** `NODE_ENV=development` on a throwaway
  SQLite file, so the console SMS adapter and the dev OTP route
  (`AUTH_DEV_OTP=true`, `GET /api/auth/phone/dev/last-otp`) are allowed;
  both are refused under `NODE_ENV=production`. `E2E_ROUTES=true` mounts
  `GET /api/e2e/review-queue` (`apps/strapi/src/e2e.ts`), guarded by
  `can(leadSubmission, review)`, because no content type uses the policy yet.
  Email goes to Mailpit; the tests read it through Mailpit's HTTP API.

The role test promotes a user through Strapi's admin API (it registers the
first admin of the fresh database), as an editor would in the admin panel.

Playwright shares the client container's network, so the browser opens
`http://localhost:3000` (plain-http localhost: the session cookies are not
`Secure`), and Strapi and Mailpit are `http://strapi:1337` and
`http://mailpit:8025`.

## Against another stack

The tests only need URLs:

| Variable | Default |
| --- | --- |
| `E2E_BASE_URL` | `http://localhost:3000` (the client) |
| `E2E_STRAPI_URL` | `http://localhost:1337` |
| `E2E_MAILPIT_URL` | `http://localhost:8025` |
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | the Strapi admin the role test registers or signs in as |

Strapi must run with `CMS_FEATURES_AUTH=1 AUTH_DEV_OTP=true E2E_ROUTES=true`,
outside production, sending email to Mailpit, with `CLIENT_URL` set to the
client; the client must be built with `CMS_FEATURES_AUTH=1`. Then:

```sh
pnpm --filter @cms/e2e exec playwright install chromium   # once
pnpm --filter @cms/e2e test:e2e
```
