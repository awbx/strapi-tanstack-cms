/**
 * Runs the CLI without questions on this repository (--template) and checks
 * the projects it makes. The first one is installed and typechecked: the
 * workflow example's removal must leave a project that compiles, and the
 * pruned route tree must be what TanStack's generator writes.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { getEnv } from '../src/env.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'create-cli-test-'));

// A clean environment: no feature switch from the shell, a git identity of its own.
const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('CMS_FEATURES_') && !key.startsWith('TURBO_')));
const gitConfig = join(work, 'gitconfig');
writeFileSync(gitConfig, '[user]\n\tname = Test User\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n');
Object.assign(env, { GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' });

function create(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args, '--yes', '--template', repo], { cwd: work, env, encoding: 'utf8' });
}
const read = (project: string, file: string) => readFileSync(join(work, project, file), 'utf8');
const exists = (project: string, file: string) => existsSync(join(work, project, file));
const sh = (cwd: string, command: string, args: string[]) => execFileSync(command, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

after(() => rmSync(work, { recursive: true, force: true }));

describe('a project without the workflow example, not installed', { timeout: 600_000 }, () => {
  const project = 'site';
  const dir = join(work, project);
  before(() => {
    const result = create([project, '--no-install', '--features', 'search,forms', '--locales', 'en,fr,es', '--site-name', 'Atlas Docs', '--brand-color', '#2563eb']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('names the project', () => {
    assert.equal(JSON.parse(read(project, 'package.json')).name, 'site');
    assert.match(read(project, 'README.md'), /^# site\n/);
    assert.ok(!read(project, 'README.md').includes('create-cli:begin'));
  });

  it('leaves out the template repository\'s own files', () => {
    assert.ok(!exists(project, 'packages/create-strapi-tanstack-cms'));
    assert.ok(!read(project, 'pnpm-lock.yaml').includes('packages/create-strapi-tanstack-cms:'));
    assert.ok(!exists(project, '.github/workflows/publish-cli.yml'));
    assert.ok(exists(project, '.github/workflows/ci.yml'));
    assert.ok(exists(project, 'LICENSE'));
  });

  it('removes the workflow example', () => {
    for (const path of [
      'apps/strapi/src/plugins/workflow-example',
      'apps/client/src/features/workflow-example',
      'apps/client/src/routes/_protected/requests',
      'packages/strapi-schemas/src/workflow-example',
      'scripts/remove-workflow-example.sh',
    ]) {
      assert.ok(!exists(project, path), path);
    }
    const left = spawnSync('git', ['grep', '-n', '-E', 'CMS_FEATURES_WORKFLOW_EXAMPLE|WORKFLOW_EXAMPLE_FEATURES|workflow-example:(begin|end)'], { cwd: dir, encoding: 'utf8' });
    assert.equal(left.stdout, '');
    assert.ok(!read(project, 'apps/client/src/routeTree.gen.ts').includes('requests'));
  });

  it('writes .env files with long secrets and the feature switches', () => {
    const root = read(project, '.env');
    const strapi = read(project, 'apps/strapi/.env');
    const client = read(project, 'apps/client/.env');
    for (const key of ['DATABASE_PASSWORD', 'APP_KEYS', 'API_TOKEN_SALT', 'ADMIN_JWT_SECRET', 'TRANSFER_TOKEN_SALT', 'ENCRYPTION_KEY', 'JWT_SECRET', 'MEILISEARCH_MASTER_KEY']) {
      const value = getEnv(root, key) ?? '';
      for (const part of value.split(',')) assert.ok(part.length >= 32, `${key}: ${value}`);
      if (key !== 'DATABASE_PASSWORD' && key !== 'MEILISEARCH_MASTER_KEY') assert.equal(getEnv(strapi, key), value, `apps/strapi/.env ${key}`);
    }
    assert.notEqual(getEnv(root, 'MEILISEARCH_MASTER_KEY'), 'dev-meilisearch-master-key-change-me');
    assert.equal(getEnv(strapi, 'MEILISEARCH_ADMIN_KEY'), getEnv(root, 'MEILISEARCH_ADMIN_KEY'));
    assert.equal(getEnv(client, 'MEILISEARCH_SEARCH_KEY'), getEnv(root, 'MEILISEARCH_SEARCH_KEY'));
    assert.equal(getEnv(client, 'PREVIEW_SECRET'), getEnv(strapi, 'PREVIEW_SECRET'));
    assert.equal(getEnv(client, 'REVALIDATE_SECRET'), getEnv(strapi, 'REVALIDATE_SECRET'));
    for (const text of [root, strapi, client]) {
      assert.equal(getEnv(text, 'CMS_FEATURES_AUTH'), '0');
      assert.equal(getEnv(text, 'CMS_FEATURES_SEARCH'), '1');
      assert.equal(getEnv(text, 'CMS_FEATURES_FORMS'), '1');
      assert.equal(getEnv(text, 'CMS_FEATURES_NEWSLETTER'), '0');
      assert.equal(getEnv(text, 'CMS_FEATURES_CONSENT'), '0');
      assert.equal(getEnv(text, 'CMS_FEATURES_WORKFLOW_EXAMPLE'), undefined);
    }
  });

  it('applies the brand and the languages', () => {
    assert.match(read(project, 'apps/client/src/styles.css'), /--primary: oklch\(0\.546 0\.215 262\.9\);/);
    assert.match(read(project, 'apps/strapi/src/admin/theme.ts'), /primary600: '#2563eb'/);
    assert.equal(JSON.parse(read(project, 'apps/strapi/data/en.json')).global.metaTitleSuffix, 'Atlas Docs');
    assert.equal(JSON.parse(read(project, 'apps/strapi/data/fr.json')).global.metaTitleSuffix, 'Atlas Docs');
    assert.match(read(project, 'apps/client/src/components/layout/brand-mark.tsx'), /Atlas Docs<span/);
    assert.deepEqual(JSON.parse(read(project, 'apps/strapi/data/locales.json')), {
      defaultLocale: 'en',
      locales: [
        { code: 'en', name: 'English (en)' },
        { code: 'fr', name: 'French (fr)' },
        { code: 'es', name: 'Spanish (es)' },
      ],
    });
  });

  it('commits everything but the .env files, as the user', () => {
    assert.equal(sh(dir, 'git', ['log', '--format=%an <%ae>|%s']).trim(), 'Test User <test@example.com>|Initial commit from create-strapi-tanstack-cms');
    assert.equal(sh(dir, 'git', ['status', '--porcelain']), '');
    assert.equal(sh(dir, 'git', ['ls-files', '.env', 'apps/strapi/.env', 'apps/client/.env']), '');
  });

  it('installs from the lockfile and typechecks', () => {
    sh(dir, 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline']);
    sh(dir, 'pnpm', ['--filter', '@cms/shared', '--filter', '@cms/forms', '--filter', '@cms/strapi-schemas', 'run', 'build']);
    sh(join(dir, 'packages/shared'), 'pnpm', ['exec', 'tsc', '-p', 'tsconfig.json', '--noEmit']);
    sh(join(dir, 'apps/client'), 'pnpm', ['exec', 'tsc', '--noEmit']);
  });

  it('pruned the route tree as the router generator writes it', () => {
    const client = join(dir, 'apps/client');
    sh(client, process.execPath, [
      '--input-type=module',
      '-e',
      `
        import { readFileSync } from 'node:fs'
        import { createRequire } from 'node:module'
        const plugin = createRequire(process.cwd() + '/package.json').resolve('@tanstack/router-plugin/package.json')
        const { Generator, getConfig } = await import(createRequire(plugin).resolve('@tanstack/router-generator'))
        const marker = '._addFileTypes<FileRouteTypes>()'
        const current = readFileSync('src/routeTree.gen.ts', 'utf8')
        const footer = [current.slice(current.indexOf(marker) + marker.length).trim()]
        const config = getConfig({ target: 'react', autoCodeSplitting: true, routeTreeFileFooter: footer }, process.cwd())
        await new Generator({ config, root: process.cwd() }).run()
      `,
    ]);
    assert.equal(sh(dir, 'git', ['status', '--porcelain', 'apps/client/src/routeTree.gen.ts']), '');
  });
});

describe('a project with accounts and the workflow example, no git', { timeout: 120_000 }, () => {
  const project = 'accounts';
  before(() => {
    const result = create([
      project,
      '--no-install',
      '--no-git',
      '--features',
      'accounts,workflow-example,newsletter',
      '--auth',
      'magic-link,password,access-control',
      '--default-locale',
      'fr',
      '--locales',
      'fr',
    ]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('keeps the example and switches on what was kept', () => {
    assert.ok(exists(project, 'apps/strapi/src/plugins/workflow-example'));
    assert.ok(exists(project, 'scripts/remove-workflow-example.sh'));
    for (const file of ['.env', 'apps/strapi/.env', 'apps/client/.env']) {
      const text = read(project, file);
      assert.equal(getEnv(text, 'CMS_FEATURES_AUTH'), 'password,magic-link,access-control', file);
      assert.equal(getEnv(text, 'CMS_FEATURES_WORKFLOW_EXAMPLE'), '1', file);
      assert.equal(getEnv(text, 'CMS_FEATURES_NEWSLETTER'), '1', file);
      assert.equal(getEnv(text, 'CMS_FEATURES_SEARCH'), '0', file);
    }
  });

  it('keeps the template colours and has no repository', () => {
    assert.ok(!exists(project, '.git'));
    assert.equal(read(project, 'apps/client/src/styles.css'), readFileSync(join(repo, 'apps/client/src/styles.css'), 'utf8'));
    assert.equal(JSON.parse(read(project, 'apps/strapi/data/locales.json')).defaultLocale, 'fr');
    assert.equal(JSON.parse(read(project, 'apps/strapi/data/en.json')).global.metaTitleSuffix, 'Accounts');
  });
});

describe('refusals', () => {
  it('refuses a directory that is not empty, unless --force', () => {
    mkdirSync(join(work, 'taken'));
    writeFileSync(join(work, 'taken', 'notes.txt'), 'mine');
    const result = create(['taken', '--no-install', '--no-git']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not empty/);
    assert.equal(readFileSync(join(work, 'taken', 'notes.txt'), 'utf8'), 'mine');
  });

  it('refuses an invalid name and an unknown flag', () => {
    assert.equal(create(['bad', '--name', 'Bad Name']).status, 1);
    assert.equal(create(['bad', '--frobnicate']).status, 2);
    assert.ok(!existsSync(join(work, 'bad')));
  });
});
