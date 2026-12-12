#!/usr/bin/env node
/**
 * create-strapi-tanstack-cms: `pnpm create strapi-tanstack-cms my-site`.
 * Asks what to keep (features, languages, brand), copies the template from
 * GitHub (the release matching this version), and sets the project up.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { basename, relative, resolve } from 'node:path';

import * as p from '@clack/prompts';

import { HELP, parse, type Args } from './args.ts';
import { brandPalette, normalizeHex } from './brand.ts';
import {
  AUTH_METHOD_LABELS,
  AUTH_METHODS,
  DEFAULT_AUTH_METHODS,
  DEFAULT_FEATURES,
  FEATURE_LABELS,
  FEATURES,
  featureNotes,
  validateFeatures,
  type AuthMethod,
  type Feature,
} from './features.ts';
import { LOCALE_CODES, LOCALES, localeNotes, resolveLocales, type LocaleCode } from './locales.ts';
import { toValidName, validateName } from './name.ts';
import { applyBrand, applyLocales, applyName, gitCommit, gitInit, removeGit, removeWorkflowExample, writeEnvFiles } from './project.ts';
import { dockerReady, hasCommand, invokedBy, pnpmCommand, REQUIRED_PNPM_MAJOR, run } from './run.ts';
import { copyTemplate, downloadTemplate, stripRepoFiles } from './template.ts';

const VERSION: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

/** `my-site` -> `My Site`. */
const titleOf = (name: string) =>
  (name.split('/').at(-1) ?? name)
    .split(/[-_.~]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ') || 'My Site';

class Cancelled extends Error {}

/** A prompt's answer, or exit on Ctrl-C. */
function answer<T>(value: T): Exclude<T, symbol> {
  if (p.isCancel(value)) throw new Cancelled();
  return value as Exclude<T, symbol>;
}

const isEmptyDir = async (dir: string) => !existsSync(dir) || (await readdir(dir)).filter((entry) => entry !== '.DS_Store').length === 0;

interface Plan {
  target: string;
  name: string;
  features: Feature[];
  authMethods: AuthMethod[];
  defaultLocale: LocaleCode;
  locales: LocaleCode[];
  siteName: string;
  brandColor?: string;
  install: boolean;
  pnpm?: string[];
  git: boolean;
  docker: boolean;
}

/** The answers: from the flags, else the prompts (interactive), else the defaults. */
async function plan(args: Args, interactive: boolean): Promise<Plan> {
  // 1. Directory and name.
  const dir =
    args.dir ??
    (interactive
      ? answer(await p.text({ message: 'Where should the project go?', placeholder: 'my-site', defaultValue: 'my-site' }))
      : 'my-site');
  const target = resolve(dir);
  if (!args.force && !(await isEmptyDir(target))) {
    throw new Error(`${relative(process.cwd(), target) || '.'} is not empty: pick another directory, or pass --force to write into it.`);
  }
  const suggested = toValidName(basename(target));
  let name = args.name;
  if (name !== undefined) {
    const problem = validateName(name);
    if (problem) throw new Error(`--name: ${problem}`);
  } else if (interactive) {
    name = answer(
      await p.text({ message: 'Package name', placeholder: suggested, defaultValue: suggested, validate: (value) => (value ? validateName(value) : undefined) }),
    );
  } else name = suggested;

  // 2. Features.
  let features: Feature[] =
    args.features ??
    (args.auth?.length ? [...DEFAULT_FEATURES, 'accounts'] : undefined) ??
    (interactive
      ? answer(
          await p.multiselect<Feature>({
            message: 'Features to keep (unchecked: switched off; the workflow example is removed)',
            options: FEATURES.map((value) => ({ value, ...FEATURE_LABELS[value] })),
            initialValues: DEFAULT_FEATURES,
            required: false,
          }),
        )
      : DEFAULT_FEATURES);
  features = FEATURES.filter((feature) => features.includes(feature));
  let authMethods: AuthMethod[] = [];
  if (features.includes('accounts')) {
    authMethods =
      args.auth ??
      (interactive
        ? answer(
            await p.multiselect<AuthMethod>({
              message: 'Accounts: sign-in methods and access control',
              options: AUTH_METHODS.map((value) => ({ value, ...AUTH_METHOD_LABELS[value] })),
              initialValues: DEFAULT_AUTH_METHODS,
              required: true,
            }),
          )
        : DEFAULT_AUTH_METHODS);
  }
  const errors = validateFeatures({ features, authMethods });
  if (errors.length) throw new Error(errors.join('\n'));

  // 3. Languages and brand.
  const defaultLocale =
    args.defaultLocale ??
    (interactive
      ? answer(
          await p.select<LocaleCode>({
            message: 'Default content language',
            options: LOCALE_CODES.map((code) => ({ value: code, label: `${LOCALES[code]} (${code})` })),
            initialValue: 'en',
          }),
        )
      : 'en');
  let locales = args.locales;
  if (!locales && interactive) {
    locales = answer(
      await p.multiselect<LocaleCode>({
        message: 'Other languages',
        options: LOCALE_CODES.filter((code) => code !== defaultLocale).map((code) => ({
          value: code,
          label: `${LOCALES[code]} (${code})`,
          hint: code === 'fr' || code === 'en' ? 'demo content and interface' : 'no demo content, interface in English',
        })),
        initialValues: defaultLocale === 'fr' ? (['en'] as LocaleCode[]) : (['fr'] as LocaleCode[]).filter((code) => code !== defaultLocale),
        required: false,
      }),
    );
  }
  const localeChoice = resolveLocales(defaultLocale, locales ?? ['en', 'fr']);

  const siteName =
    args.siteName ??
    (interactive
      ? answer(await p.text({ message: 'Site name', placeholder: titleOf(name), defaultValue: titleOf(name) }))
      : titleOf(name));

  let brandColor = args.brandColor;
  if (brandColor !== undefined) {
    if (!normalizeHex(brandColor)) throw new Error(`--brand-color: "${brandColor}" is not a hex colour (e.g. #2563eb).`);
  } else if (interactive) {
    const value = answer(
      await p.text({
        message: 'Brand colour (hex; empty keeps the template\'s vermilion #ce2e09)',
        placeholder: '#2563eb',
        defaultValue: '',
        validate: (input) => (!input || normalizeHex(input) ? undefined : 'A hex colour, e.g. #2563eb'),
      }),
    );
    brandColor = value || undefined;
  }
  if (brandColor && interactive) for (const warning of brandPalette(brandColor).warnings) p.log.warn(warning);

  // 4. Setup.
  let install = args.install ?? (interactive ? answer(await p.confirm({ message: 'Install dependencies (pnpm install)?', initialValue: true })) : true);
  let pnpm: string[] | undefined;
  if (install) {
    pnpm = pnpmCommand(process.cwd());
    const agent = invokedBy();
    if (pnpm?.[0] === 'corepack') {
      const message = `The template needs pnpm ${REQUIRED_PNPM_MAJOR} (pinned in its package.json)${agent && agent.name !== 'pnpm' ? `; you ran this with ${agent.name}` : ''}, and there is no pnpm ${REQUIRED_PNPM_MAJOR} on the PATH. Install with corepack (Node's own; it fetches the pinned pnpm)?`;
      const useCorepack = interactive ? answer(await p.confirm({ message, initialValue: true })) : true;
      if (!useCorepack) pnpm = undefined;
    }
    if (!pnpm) {
      p.log.warn(`No pnpm ${REQUIRED_PNPM_MAJOR} or corepack: skipping the install. Install pnpm ${REQUIRED_PNPM_MAJOR} (npm i -g pnpm@${REQUIRED_PNPM_MAJOR}), then run \`pnpm install\`.`);
      install = false;
    }
  }
  const git = args.git ?? (interactive ? answer(await p.confirm({ message: 'Create a git repository with a first commit?', initialValue: true })) : true);
  let docker = args.docker ?? false;
  if (args.docker === undefined && interactive && dockerReady()) {
    docker = answer(await p.confirm({ message: 'Start the stack with Docker at the end (make up)?', initialValue: false }));
  }

  return { target, name: name!, features, authMethods, ...localeChoice, siteName, brandColor, install, pnpm, git, docker };
}

/** A step: a spinner when interactive, a line otherwise. */
async function step<T>(interactive: boolean, message: string, work: () => Promise<T>): Promise<T> {
  if (!interactive) {
    console.log(`- ${message}`);
    return work();
  }
  const spinner = p.spinner();
  spinner.start(message);
  try {
    const result = await work();
    spinner.stop(message);
    return result;
  } catch (error) {
    spinner.error(`${message}: failed`);
    throw error;
  }
}

async function create(args: Args, plan: Plan, interactive: boolean): Promise<void> {
  const { target } = plan;
  const created = !existsSync(target);
  await mkdir(target, { recursive: true });
  const ref = args.ref ?? `v${VERSION}`;
  const notes: string[] = [];
  const warn = (message: string) => (interactive ? p.log.warn(message) : console.warn(`! ${message}`));

  try {
    if (args.template) await step(interactive, `Copying the template from ${args.template}`, () => copyTemplate(resolve(args.template!), target));
    else await step(interactive, `Downloading the template (${ref})`, () => downloadTemplate(ref, target));
  } catch (error) {
    if (created) await rm(target, { recursive: true, force: true });
    throw error;
  }

  await step(interactive, 'Removing the template repository\'s own files', () => stripRepoFiles(target));
  const warnings = await step(interactive, 'Applying the name, brand and languages', async () => {
    await applyName(target, plan.name);
    await applyLocales(target, plan);
    return applyBrand(target, plan.siteName, plan.brandColor);
  });
  for (const warning of warnings) notes.push(`Brand colour: ${warning}`);

  const removeExample = !plan.features.includes('workflow-example');
  const canGit = hasCommand('git');
  if ((plan.git || removeExample) && !canGit) warn('git is not on the PATH: no repository' + (removeExample ? ', and the workflow example stays (switched off).' : '.'));
  if (canGit && (plan.git || removeExample)) await step(interactive, 'Creating the git repository', () => gitInit(target));
  let exampleRemoved = false;
  if (removeExample && canGit) {
    try {
      await step(interactive, 'Removing the workflow example', () => removeWorkflowExample(target));
      exampleRemoved = true;
    } catch (error) {
      warn(`The workflow example stays (switched off): ${(error as Error).message}`);
    }
  }
  const envFiles = await step(interactive, 'Writing .env files with new secrets', () =>
    // An example that could not be removed has no switch written: off, as in FEATURES.
    writeEnvFiles(target, { features: plan.features, authMethods: plan.authMethods }),
  );
  if (!plan.git && canGit) await removeGit(target);

  let installed = false;
  if (plan.install && plan.pnpm) {
    const [command, ...prefix] = plan.pnpm;
    try {
      if (interactive) p.log.step(`Installing dependencies (${plan.pnpm.join(' ')} install)`);
      else console.log(`- Installing dependencies (${plan.pnpm.join(' ')} install)`);
      await run(command!, [...prefix, 'install'], { cwd: target, inherit: true });
      installed = true;
    } catch (error) {
      warn(`The install failed; run \`pnpm install\` in the project. ${(error as Error).message}`);
    }
    if (installed && exampleRemoved) {
      try {
        await step(interactive, 'Regenerating the API types (pnpm cms-types)', () => run(command!, [...prefix, 'cms-types'], { cwd: target }));
      } catch (error) {
        warn(`\`pnpm cms-types\` failed; run it in the project. ${(error as Error).message.split('\n')[0]}`);
      }
    }
  }

  if (plan.git && canGit) {
    const committed = await step(interactive, 'Making the first commit', () => gitCommit(target, 'Initial commit from create-strapi-tanstack-cms'));
    if (!committed) notes.push('No first commit: set your git user.name and user.email, then `git commit -m "Initial commit"` (everything is added).');
  }

  if (plan.docker) {
    try {
      await run('make', ['up'], { cwd: target, inherit: true });
    } catch (error) {
      warn(`\`make up\` failed: ${(error as Error).message.split('\n')[0]}`);
    }
  }

  // Next steps.
  const cd = relative(process.cwd(), target) || '.';
  const steps = [`cd ${cd.includes(' ') ? JSON.stringify(cd) : cd}`];
  if (!installed) steps.push('pnpm install');
  if (!installed && exampleRemoved) steps.push('pnpm cms-types          # API types without the workflow example');
  steps.push('pnpm dev                # site http://localhost:3000, admin http://localhost:1337/admin');
  if (!plan.docker) steps.push('# or, with Docker:', 'make up                 # site http://localhost, admin http://localhost/strapi/admin');

  notes.push(`Secrets were generated into ${envFiles.join(', ')} (git ignores them). Keep them out of the repository.`);
  notes.push(...featureNotes(plan), ...localeNotes(plan));
  notes.push('The demo logo (Acme) is seeded from apps/strapi/data/uploads/logo.png: replace it there or in the admin (Global > Navbar, Footer).');

  if (interactive) {
    p.note(notes.map((note) => `- ${note}`).join('\n'), 'Good to know');
    p.note(steps.join('\n'), 'Next steps');
    p.outro(`${plan.siteName} is ready in ${cd}.`);
  } else {
    console.log(`\nGood to know:\n${notes.map((note) => `- ${note}`).join('\n')}`);
    console.log(`\nNext steps:\n${steps.map((line) => `  ${line}`).join('\n')}\n`);
    console.log(`${plan.siteName} is ready in ${cd}.`);
  }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  let args: Args;
  try {
    args = parse(argv);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (args.version) {
    console.log(VERSION);
    return 0;
  }
  const interactive = !args.yes && Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (interactive) p.intro(`create-strapi-tanstack-cms ${VERSION}`);
  else if (!args.yes) console.log('No terminal to ask in: taking the defaults for what the flags do not say (as --yes).');
  try {
    const answers = await plan(args, interactive);
    await create(args, answers, interactive);
    return 0;
  } catch (error) {
    if (error instanceof Cancelled) {
      p.cancel('Cancelled.');
      return 1;
    }
    if (interactive) p.cancel((error as Error).message);
    else console.error(`Error: ${(error as Error).message}`);
    return 1;
  }
}

process.exitCode = await main();
