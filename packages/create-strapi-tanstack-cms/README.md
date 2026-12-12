# create-strapi-tanstack-cms

Creates a project from [strapi-tanstack-cms](https://github.com/awbx/strapi-tanstack-cms), a CMS template with **Strapi 5** for content and **TanStack Start** for the site, in one pnpm monorepo.

```bash
pnpm create strapi-tanstack-cms my-site
# or
npm create strapi-tanstack-cms@latest my-site
yarn create strapi-tanstack-cms my-site
bunx create-strapi-tanstack-cms my-site
```

Requirements: Node.js 22 or later. The project itself uses pnpm 12 (pinned in its `package.json`); without it, the CLI offers to install through corepack, which comes with Node.js. Removing the workflow example needs `bash` and `perl` (macOS and Linux have them; on Windows use WSL or Git Bash). Unpacking the template uses the system's `tar` (macOS, Linux and Windows 10 or later).

## What it asks

1. **Directory and package name.** The name defaults to the directory's and must be a valid npm name. A directory that is not empty is refused unless you pass `--force`.
2. **Features to keep.** Accounts (then the sign-in methods: email and password, magic link, phone code, and access control), site search, form builder, newsletter, cookie consent, workflow example. A feature you uncheck is switched off in the generated `.env` files (the `CMS_FEATURES_*` variables); its code stays, so you can turn it on later. The workflow example is different: unchecked, its code is removed with the template's own script (`scripts/remove-workflow-example.sh`).
3. **Languages and brand.** The default content language and the others (en, fr, ar, es, de, it, pt, nl), the site's name and a brand colour (hex).
   - The languages go to `apps/strapi/data/locales.json`: Strapi creates them on first start and makes the default one Strapi's default. The demo content exists in English and French. English goes to `en` when you keep it, else to your default language (to replace); French goes to `fr`. A language without demo content shows the default language's pages, menus and settings with a "not available in this language yet" notice until editors translate them.
   - The site's own interface words (buttons, labels) exist in English and French only. Other languages fall back to English until you add a catalog (`apps/client/src/lib/i18n/messages`, see the guide's "UI strings"). Right-to-left layout (Arabic) is not built in.
   - The site's name replaces the placeholder "Acme" in the seeded global settings (title suffix, meta title, footer) and in the wordmark shown when there is no logo. The seeded logo image is still Acme's: replace `apps/strapi/data/uploads/logo.png` or set yours in the admin.
   - The brand colour becomes the primary colour of the site (`apps/client/src/styles.css`, light and dark themes) and of the Strapi admin (`apps/strapi/src/admin/theme.ts`). The CLI checks contrast against WCAG AA (4.5:1) and warns when text on buttons or links would be hard to read. Empty keeps the template's colours.
4. **Setup.** Install dependencies, create a git repository with a first commit, and, if Docker is running, start the stack with `make up`.

Then it:

- writes `.env`, `apps/strapi/.env` and `apps/client/.env` from their `.env.example`, with new secrets (32 random bytes each: `APP_KEYS`, the salts and JWT secrets, `ENCRYPTION_KEY`, the database password, `PREVIEW_SECRET`, `REVALIDATE_SECRET`, a new Meilisearch master key and the two keys made from it) and the feature switches. Git ignores these files;
- sets the root `package.json` name and the README title;
- removes what belongs to the template's repository only: this CLI (`packages/create-strapi-tanstack-cms`, its entry in `pnpm-lock.yaml`, its publish workflow), the release setup (release-please's config and manifest, the workflow that runs it) and `CHANGELOG.md`. The CI workflow, `renovate.json`, `SECURITY.md` and `LICENSE` stay;
- after the install, regenerates the API types (`pnpm cms-types`) when the workflow example was removed;
- makes the first commit with your git `user.name` and `user.email` (none set: the files are added, the commit is left to you);
- prints the next steps: `pnpm dev` (site on http://localhost:3000, admin on http://localhost:1337/admin) or `make up` with Docker (http://localhost, admin on http://localhost/strapi/admin).

## Flags

Every question has a flag. `--yes` takes the defaults for whatever is not given; without a terminal (CI), the CLI behaves as with `--yes`.

| Flag | Default |
| --- | --- |
| `[dir]` | `my-site` |
| `--name <name>` | from the directory |
| `--features <list>` | `search,forms,newsletter,consent` (any of `accounts`, `search`, `forms`, `newsletter`, `consent`, `workflow-example`, or `none`) |
| `--auth <list>` | `password` (any of `password`, `magic-link`, `phone-otp`, `access-control`; giving it keeps accounts) |
| `--default-locale <code>` | `en` |
| `--locales <list>` | `en,fr` (the default is added if missing) |
| `--site-name <name>` | from the package name (`my-site` gives "My Site") |
| `--brand-color <hex>` | the template's colours |
| `--ref <tag\|branch>` | `v<this CLI's version>`, the matching template release |
| `--template <path>` | a local copy of the template instead of the download (offline, tests) |
| `--no-install` | install |
| `--no-git` | create a repository |
| `--docker` | do not run `make up` |
| `--force` | refuse a directory that is not empty |
| `-y`, `--yes` | ask |

```bash
# Accounts with password and magic link, no search, French by default, a blue brand.
pnpm create strapi-tanstack-cms my-site --yes \
  --features accounts,forms,newsletter,consent --auth password,magic-link \
  --default-locale fr --locales fr,en --site-name "Mon site" --brand-color "#1d4ed8"
```

Without `--install` and with the workflow example removed, run `pnpm install` and then `pnpm cms-types` in the project: the generated API types still list the example's endpoints until then (harmless, but the CI's drift check reports them).

## Template version

The CLI downloads the GitHub release tarball of the tag matching its own version (`create-strapi-tanstack-cms@0.3.0` uses `v0.3.0`), so a given CLI always makes the same project. `--ref main` takes the latest code instead; `--template ../strapi-tanstack-cms` uses a local checkout (the files git knows, or every file but `node_modules`, builds and `.env` files outside git).

## Dependencies

One runtime dependency, `@clack/prompts` (the prompts; it brings a few small packages of its own). The CLI is one ESM file built with esbuild. The download uses Node's `fetch` and the system's `tar`, which avoids a tar library (and its advisories) and keeps `npm create` fast.

## Development

```bash
pnpm --filter create-strapi-tanstack-cms test     # unit and integration tests, then tsc
pnpm --filter create-strapi-tanstack-cms build    # dist/index.js
node packages/create-strapi-tanstack-cms/src/cli.ts /tmp/site --template . --yes --no-install
```

The integration test runs the CLI on this repository (`--template`), installs the result and typechecks it, and checks that the route tree it prunes when removing the workflow example is what TanStack Router's generator writes.

## Publishing

`.github/workflows/publish-cli.yml` publishes from the release tag `v<version>` with `npm publish --provenance --access public`: on `workflow_call` (the release workflow calls it with the version) or by hand (`workflow_dispatch`). The package's version must be the release's (release-please bumps it with the repository's).

Authentication is npm trusted publishing (OIDC: no token stored, provenance signed by npm). npm tries it first and falls back to the `NPM_TOKEN` secret when the secret is set.

1. **First publish.** A trusted publisher is configured on a package that exists, so the first version goes out with a token: create a granular access token on npmjs.com (Access Tokens > Generate New Token > Granular, packages: read and write, "Bypass two-factor authentication" on for automation) and save it as the repository secret `NPM_TOKEN`. Release, or run the workflow by hand.
2. **Trusted publisher.** On npmjs.com, open the package, Settings > Trusted publishing > GitHub Actions, and enter:
   - Organization or user: `awbx`
   - Repository: `strapi-tanstack-cms`
   - Workflow filename: **`release-please.yml`**, the calling workflow. When `publish-cli.yml` runs as a reusable workflow, npm checks the workflow that started the run (the caller), not the file that runs `npm publish`. Enter only the file name, with its extension.
   - Environment: leave empty (the workflow uses none).

   To also publish by hand (Actions > Publish create CLI > Run workflow), add a second trusted publisher with the workflow filename `publish-cli.yml`: a run started by hand has no caller, so npm checks that file. A package can have up to 10 trusted publishers.
3. **Then** remove the `NPM_TOKEN` secret (and revoke the token), and in the package's Settings > Publishing access choose "Require two-factor authentication and disallow tokens".

`package.json`'s `repository.url` (`git+https://github.com/awbx/strapi-tanstack-cms.git`) must match the repository, or npm refuses the provenance. Trusted publishing needs npm 11.5.1 or later and Node 22.14 or later on a GitHub-hosted runner (the workflow installs npm 11).

## License

MIT
