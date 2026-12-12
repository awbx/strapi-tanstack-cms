/**
 * Getting the template: the GitHub release tarball of a tag (by default the
 * one matching this CLI's version), a branch, or a local checkout. Then the
 * files that only make sense in the template's own repository go.
 */
import { spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const REPOSITORY = 'awbx/strapi-tanstack-cms';
export const CLI_PACKAGE_DIR = 'packages/create-strapi-tanstack-cms';

/** The tarball of a tag or branch (codeload resolves both). */
export const tarballUrl = (ref: string) => `https://codeload.github.com/${REPOSITORY}/tar.gz/${encodeURIComponent(ref).replace(/%2F/g, '/')}`;

/**
 * Downloads and unpacks `ref` into `target` (which must exist and be empty).
 * Unpacking uses the system's `tar` (macOS, Linux and Windows 10+ ship one):
 * no tar library to install, and none of their advisories to carry.
 */
export async function downloadTemplate(ref: string, target: string): Promise<void> {
  const url = tarballUrl(ref);
  const response = await fetch(url, { redirect: 'follow' });
  if (response.status === 404) {
    throw new Error(`${REPOSITORY} has no tag or branch "${ref}" (${url}). Pick one with --ref, e.g. --ref main.`);
  }
  if (!response.ok || !response.body) throw new Error(`Downloading ${url} failed: HTTP ${response.status}.`);
  const scratch = await mkdtemp(join(tmpdir(), 'create-strapi-tanstack-cms-'));
  try {
    const archive = join(scratch, 'template.tar.gz');
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(archive));
    const result = spawnSync('tar', ['-xzf', archive, '-C', target, '--strip-components=1'], { encoding: 'utf8' });
    if (result.error) throw new Error(`Unpacking needs \`tar\` on the PATH: ${result.error.message}`);
    if (result.status !== 0) throw new Error(`Unpacking ${url} failed: ${result.stderr.trim()}`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Never copied from a local template: dependencies, builds, local state and secrets. */
const SKIPPED = new Set(['node_modules', '.git', '.turbo', 'dist', 'build', '.output', '.vinxi', '.tmp', '.cache', 'coverage', 'test-results', 'playwright-report']);
const SKIPPED_FILES = /^\.env(?:\.(?!example$).*)?$/;

/**
 * Copies a local template into `target`. In a git checkout, the files git
 * knows (tracked and new, not ignored), so the copy is what a clone of it
 * would be; elsewhere, every file but dependencies, builds and .env files.
 */
export async function copyTemplate(source: string, target: string): Promise<void> {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: source, encoding: 'utf8' });
  if (listed.status === 0 && listed.stdout) {
    for (const file of new Set(listed.stdout.split('\0').filter(Boolean))) {
      const from = join(source, file);
      const info = await stat(from).catch(() => undefined);
      if (!info?.isFile()) continue; // deleted in the working tree
      await mkdir(dirname(join(target, file)), { recursive: true });
      await cp(from, join(target, file), { preserveTimestamps: false });
    }
    return;
  }
  await cp(source, target, {
    recursive: true,
    filter: (from) => {
      const name = relative(source, from).split(sep).at(-1) ?? '';
      return !SKIPPED.has(name) && !SKIPPED_FILES.test(name);
    },
  });
}

/**
 * The template repository's own files, removed from a new project:
 * - this CLI (its package and its publish workflow), and its importer in pnpm-lock.yaml;
 * - the release setup (release-please's config and manifest, any workflow
 *   that runs release-please) and the template's CHANGELOG.md.
 * Kept: the CI workflow and any other workflow (tests, images), renovate.json,
 * SECURITY.md (it points at "this repository"), LICENSE (MIT asks to keep
 * the notice; your own code can carry your own).
 */
export const REPO_ONLY = [CLI_PACKAGE_DIR, 'CHANGELOG.md', 'release-please-config.json', '.release-please-manifest.json'];
const REPO_ONLY_WORKFLOW = /release-please|create-strapi-tanstack-cms|publish-cli\.yml/;

export async function stripRepoFiles(project: string): Promise<string[]> {
  const removed: string[] = [];
  for (const path of REPO_ONLY) {
    const full = join(project, path);
    if (await stat(full).catch(() => undefined)) {
      await rm(full, { recursive: true, force: true });
      removed.push(path);
    }
  }
  const workflows = join(project, '.github', 'workflows');
  for (const file of await readdir(workflows).catch(() => [] as string[])) {
    if (!/\.ya?ml$/.test(file)) continue;
    const text = await readFile(join(workflows, file), 'utf8');
    if (file === 'publish-cli.yml' || REPO_ONLY_WORKFLOW.test(text)) {
      await rm(join(workflows, file));
      removed.push(`.github/workflows/${file}`);
    }
  }
  const lockfile = join(project, 'pnpm-lock.yaml');
  const lock = await readFile(lockfile, 'utf8').catch(() => undefined);
  if (lock !== undefined) await writeFile(lockfile, removeImporter(lock, CLI_PACKAGE_DIR));
  return removed;
}

/**
 * pnpm-lock.yaml without one workspace project's importer, so
 * `pnpm install --frozen-lockfile` agrees with the workspace once the
 * project is gone. The packages only it used stay listed, unused (installs
 * skip them), until pnpm next resolves the lockfile (adding or updating a
 * dependency).
 */
export function removeImporter(lock: string, importer: string): string {
  const lines = lock.split('\n');
  const start = lines.findIndex((line) => line === `  ${importer}:`);
  if (start < 0) return lock;
  let end = start + 1;
  // Its lines and the blank line after it (the one before it separates the neighbours).
  while (end < lines.length && (lines[end] === '' || /^ {3,}/.test(lines[end]!))) end++;
  return [...lines.slice(0, start), ...lines.slice(end)].join('\n');
}
