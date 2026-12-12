/**
 * Command-line flags. Every prompt has a flag, so the CLI also runs without
 * questions (`--yes` takes the defaults for whatever is not given).
 */
import { parseArgs } from 'node:util';

import { AUTH_METHODS, FEATURES, type AuthMethod, type Feature } from './features.ts';

export interface Args {
  dir?: string;
  name?: string;
  features?: Feature[];
  auth?: AuthMethod[];
  defaultLocale?: string;
  locales?: string[];
  siteName?: string;
  brandColor?: string;
  ref?: string;
  template?: string;
  yes: boolean;
  install?: boolean;
  git?: boolean;
  docker?: boolean;
  force: boolean;
  help: boolean;
  version: boolean;
}

export const HELP = `Usage: create-strapi-tanstack-cms [dir] [options]

Creates a project from strapi-tanstack-cms (Strapi 5 + TanStack Start).
Asks for what is not given; --yes takes the defaults instead.

Project
  [dir]                    Directory to create (default: my-site)
  --name <name>            package.json name (default: from the directory)
  --force                  Write into a directory that is not empty

Features (what to keep; the others are switched off, the workflow example is removed)
  --features <list>        ${FEATURES.join(',')} (default: search,forms,newsletter,consent)
                           or "none"
  --auth <list>            Sign-in methods when accounts are kept: ${AUTH_METHODS.join(',')}
                           (default: password; giving it keeps accounts)

Languages and brand
  --default-locale <code>  Default content language (default: en)
  --locales <list>         Every language, e.g. en,fr,ar (default: en,fr)
  --site-name <name>       Site name (default: the project name)
  --brand-color <hex>      Primary colour, e.g. #2563eb (default: the template's vermilion)

Template
  --ref <tag|branch>       Template version on GitHub (default: v<this CLI's version>)
  --template <path>        A local copy of the template instead (offline, tests)

Setup
  --no-install             Do not install dependencies
  --no-git                 Do not create a git repository
  --docker                 Run \`make up\` at the end (needs Docker)
  -y, --yes                Accept the defaults, ask nothing
  -h, --help               This help
  -v, --version            The CLI's version
`;

const list = (value: string | undefined) =>
  value === undefined
    ? undefined
    : value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item && item !== 'none');

/** Parses argv (without node and the script). Throws on an unknown flag or a bad list item. */
export function parse(argv: string[]): Args {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      name: { type: 'string' },
      features: { type: 'string' },
      auth: { type: 'string' },
      'default-locale': { type: 'string' },
      locales: { type: 'string' },
      'site-name': { type: 'string' },
      'brand-color': { type: 'string' },
      ref: { type: 'string' },
      template: { type: 'string' },
      yes: { type: 'boolean', short: 'y' },
      // Negations as options of their own (parseArgs' allowNegative needs Node 22.4).
      install: { type: 'boolean' },
      'no-install': { type: 'boolean' },
      git: { type: 'boolean' },
      'no-git': { type: 'boolean' },
      docker: { type: 'boolean' },
      force: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (positionals.length > 1) throw new Error(`One directory only (got ${positionals.join(', ')}).`);

  const features = list(values.features) as Feature[] | undefined;
  for (const feature of features ?? []) {
    if (!FEATURES.includes(feature)) throw new Error(`--features: unknown "${feature}" (use ${FEATURES.join(', ')}).`);
  }
  const auth = list(values.auth) as AuthMethod[] | undefined;
  for (const method of auth ?? []) {
    if (!AUTH_METHODS.includes(method)) throw new Error(`--auth: unknown "${method}" (use ${AUTH_METHODS.join(', ')}).`);
  }
  // Sign-in methods given: accounts are kept.
  const withAccounts = auth?.length && features && !features.includes('accounts') ? [...features, 'accounts' as const] : features;

  return {
    dir: positionals[0],
    name: values.name,
    features: withAccounts,
    auth,
    defaultLocale: values['default-locale'],
    locales: list(values.locales),
    siteName: values['site-name'],
    brandColor: values['brand-color'],
    ref: values.ref,
    template: values.template,
    yes: values.yes ?? false,
    install: values['no-install'] ? false : values.install,
    git: values['no-git'] ? false : values.git,
    docker: values.docker,
    force: values.force ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
  };
}
