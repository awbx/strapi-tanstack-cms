/**
 * Turning a copy of the template into the user's project: names, brand,
 * languages, features, secrets, git and dependencies.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { applyBrandToAdminTheme, applyBrandToCss, applySiteNameToSeed, applySiteNameToWordmark, brandPalette } from './brand.ts';
import { ENV_FILES, generateSecrets, renderEnv, type Secrets } from './env.ts';
import { featureEnv, type FeatureChoice } from './features.ts';
import { localesConfig, type LocaleChoice } from './locales.ts';
import { pruneRouteTree } from './route-tree.ts';
import { gitConfig, hasCommand, run } from './run.ts';

export interface ProjectConfig extends FeatureChoice, LocaleChoice {
  dir: string;
  name: string;
  siteName: string;
  /** undefined keeps the template's colours. */
  brandColor?: string;
}

const read = (dir: string, file: string) => readFile(join(dir, file), 'utf8');
const write = (dir: string, file: string, text: string) => writeFile(join(dir, file), text);
const editJson = async (dir: string, file: string, edit: (json: any) => any) => {
  const json = JSON.parse(await read(dir, file));
  await write(dir, file, `${JSON.stringify(edit(json), null, 2)}\n`);
};

/** package.json's name (and a fresh version), README's title. */
export async function applyName(dir: string, name: string): Promise<void> {
  await editJson(dir, 'package.json', (pkg) => ({ ...pkg, name, version: '0.1.0' }));
  const readme = await read(dir, 'README.md').catch(() => undefined);
  if (readme !== undefined) {
    let text = readme.replace(/^# .*$/m, `# ${name}`);
    // The template's "create a project" section (marked) is about this CLI, not the new project.
    text = text.replace(/\n?<!-- create-cli:begin -->[\s\S]*?<!-- create-cli:end -->\n?/g, '');
    await write(dir, 'README.md', text);
  }
}

/** The site's name in the seed's Global (en, fr) and the wordmark; the brand colour in both themes. Returns contrast warnings. */
export async function applyBrand(dir: string, siteName: string, brandColor?: string): Promise<string[]> {
  for (const file of ['apps/strapi/data/en.json', 'apps/strapi/data/fr.json']) {
    if (existsSync(join(dir, file))) await editJson(dir, file, (json) => applySiteNameToSeed(json, siteName));
  }
  const wordmark = 'apps/client/src/components/layout/brand-mark.tsx';
  if (existsSync(join(dir, wordmark))) await write(dir, wordmark, applySiteNameToWordmark(await read(dir, wordmark), siteName));
  if (!brandColor) return [];
  const palette = brandPalette(brandColor);
  await write(dir, 'apps/client/src/styles.css', applyBrandToCss(await read(dir, 'apps/client/src/styles.css'), palette));
  await write(dir, 'apps/strapi/src/admin/theme.ts', applyBrandToAdminTheme(await read(dir, 'apps/strapi/src/admin/theme.ts'), palette));
  return palette.warnings;
}

/** apps/strapi/data/locales.json, read by the seed. */
export async function applyLocales(dir: string, choice: LocaleChoice): Promise<void> {
  await write(dir, 'apps/strapi/data/locales.json', `${JSON.stringify(localesConfig(choice), null, 2)}\n`);
}

/**
 * The .env files from their examples: secrets and feature switches. Written
 * after the workflow example's removal, which edits the examples. Ignored by
 * git (.gitignore), so never committed.
 */
export async function writeEnvFiles(dir: string, features: FeatureChoice, secrets: Secrets = generateSecrets()): Promise<string[]> {
  const switches = featureEnv(features);
  const written: string[] = [];
  for (const [file, keys] of Object.entries(ENV_FILES)) {
    const example = await read(dir, `${file}.example`).catch(() => undefined);
    if (example === undefined) continue;
    const values = Object.fromEntries(keys.map((key) => [key, secrets[key]]));
    await write(dir, file, renderEnv(example, { ...values, ...switches }));
    written.push(file);
  }
  return written;
}

export const ROUTES_OF_EXAMPLE = './routes/_protected/requests/';

/**
 * Removes the workflow example with the template's own script
 * (scripts/remove-workflow-example.sh), which works on the files git tracks:
 * the project must be a git repository with everything added. The script
 * would then reinstall and regenerate; it is run without that
 * (SKIP_REGENERATE=1), before anything is installed, and the route tree is
 * pruned here instead (the tests check this gives the router generator's
 * output). The API types are refreshed by `pnpm cms-types` once installed.
 */
export async function removeWorkflowExample(dir: string): Promise<void> {
  const script = join(dir, 'scripts', 'remove-workflow-example.sh');
  if (!existsSync(script)) throw new Error('This template version has no scripts/remove-workflow-example.sh.');
  if (!hasCommand('bash') || !hasCommand('perl', ['-v'])) {
    throw new Error('Removing the workflow example needs bash and perl (on Windows: WSL or Git Bash).');
  }
  await run('bash', ['scripts/remove-workflow-example.sh'], { cwd: dir, env: { FORCE: '1', SKIP_REGENERATE: '1' } });
  const tree = 'apps/client/src/routeTree.gen.ts';
  await write(dir, tree, pruneRouteTree(await read(dir, tree), ROUTES_OF_EXAMPLE));
}

/** A git repository with every file added (the removal script needs it). */
export async function gitInit(dir: string): Promise<void> {
  if (!existsSync(join(dir, '.git'))) await run('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  await run('git', ['add', '-A'], { cwd: dir });
}

/**
 * The first commit, as the user (their git config's name and email). Without
 * them, the files stay added and the commit is left to the user.
 */
export async function gitCommit(dir: string, message: string): Promise<boolean> {
  await run('git', ['add', '-A'], { cwd: dir });
  if (!gitConfig('user.name', dir) || !gitConfig('user.email', dir)) return false;
  const result = spawnSync('git', ['commit', '--quiet', '--no-verify', '-m', message], { cwd: dir, encoding: 'utf8' });
  return result.status === 0;
}

export const removeGit = (dir: string) => rm(join(dir, '.git'), { recursive: true, force: true });
