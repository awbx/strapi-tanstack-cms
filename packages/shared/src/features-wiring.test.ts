/**
 * The feature switches are runtime settings: every container reads them
 * when it starts (Strapi from its env, the client's server from its env, the
 * browser from the client's /app-config). Nothing may bake them into a build
 * again, and compose must hand them to both containers at run time.
 * Reads the repository's files; no build.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { FEATURE_SWITCHES } from './features.ts';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]);

const SWITCHES = sorted(FEATURE_SWITCHES);
/** Settings that used to be baked into the images and are read at run time now. */
const RUNTIME_ONLY = /^(CMS_FEATURES_\w+|VITE_STRAPI_URL|STRAPI_PUBLIC_URL|PUBLIC_URL|OIDC_ENABLED)$/;

/** A compose service's block (2-space indented services). */
const serviceBlock = (compose: string, service: string) => {
  const start = compose.indexOf(`\n  ${service}:\n`);
  assert.ok(start >= 0, `service ${service}`);
  const rest = compose.slice(start + 1);
  const end = rest.slice(1).search(/\n  [\w-]+:\n/);
  return end < 0 ? rest : rest.slice(0, end + 1);
};
/** The keys of a 6-space indented mapping under `key:` in a service block. */
const mappingKeys = (block: string, key: string) => {
  const found = block.match(new RegExp(`\\n {4,6}${key}:\\n((?: {6,8}.*\\n| *#.*\\n)*)`));
  return found ? matches(found[1], /^ {6,8}(\w+):/gm) : [];
};

describe('feature switches are read at run time', () => {
  it('the switches (sanity)', () => {
    assert.ok(SWITCHES.includes('CMS_FEATURES_AUTH'), SWITCHES.join(' '));
    assert.ok(SWITCHES.length >= 5, SWITCHES.join(' '));
  });

  it("the client's vite config defines no switch and no Strapi URL", () => {
    const vite = read('apps/client/vite.config.ts');
    assert.doesNotMatch(vite, /CMS_FEATURES_|VITE_STRAPI_URL/);
    assert.doesNotMatch(vite, /\bdefine\s*:/);
  });

  it('no client source reads a build-time Strapi URL or switch', () => {
    for (const file of ['apps/client/src/lib/utils/url.ts', 'apps/client/src/components/forms/fields/file.tsx', 'apps/client/src/server.ts']) {
      assert.doesNotMatch(read(file), /import\.meta\.env\.(VITE_STRAPI_URL|CMS_FEATURES_)/, file);
    }
  });

  it('the Dockerfiles take no switch or URL as a build argument', () => {
    for (const app of ['client', 'strapi']) {
      const dockerfile = read(`apps/${app}/Dockerfile`);
      const args = matches(dockerfile, /^ARG (\w+)/gm);
      assert.deepEqual(args.filter((name) => RUNTIME_ONLY.test(name)), [], `apps/${app}/Dockerfile ARGs`);
      assert.doesNotMatch(dockerfile, /CMS_FEATURES_\w+="\$/, `apps/${app}/Dockerfile passes a switch to its build`);
    }
  });

  it('turbo hashes no switch into a build (passed through to dev and tests only)', () => {
    const turbo = JSON.parse(read('turbo.json')) as { globalEnv?: string[]; globalPassThroughEnv?: string[]; tasks: Record<string, { env?: string[] }> };
    assert.deepEqual((turbo.globalEnv ?? []).filter((name) => RUNTIME_ONLY.test(name)), []);
    for (const [task, config] of Object.entries(turbo.tasks)) {
      assert.deepEqual((config.env ?? []).filter((name) => RUNTIME_ONLY.test(name)), [], `turbo task ${task}`);
    }
    assert.deepEqual(sorted((turbo.globalPassThroughEnv ?? []).filter((name) => name.startsWith('CMS_FEATURES_'))), SWITCHES);
  });

  it('compose builds with no switch or URL argument', () => {
    for (const file of ['docker-compose.yml', 'docker-compose.build.yml', 'docker-compose.e2e.yml']) {
      const compose = read(file);
      for (const service of ['strapi', 'client']) {
        const args = mappingKeys(serviceBlock(compose, service), 'args');
        assert.deepEqual(args.filter((name) => RUNTIME_ONLY.test(name)), [], `${file} ${service}.build.args`);
      }
    }
  });

  it("docker-compose.yml gives the client every switch at run time (Strapi reads them from .env)", () => {
    const compose = read('docker-compose.yml');
    const client = mappingKeys(serviceBlock(compose, 'client'), 'environment');
    assert.deepEqual(sorted(client.filter((name) => name.startsWith('CMS_FEATURES_'))), SWITCHES);
    assert.ok(client.includes('STRAPI_PUBLIC_URL'), 'client.environment.STRAPI_PUBLIC_URL');
    assert.match(serviceBlock(compose, 'strapi'), /env_file:\n\s+- path: \.env/);
  });

  it("the client's /app-config sends the switches to the browser", () => {
    const appConfig = read('apps/client/src/lib/app-config.ts');
    assert.match(appConfig, /featureSwitchValues\(env\)/);
    assert.match(appConfig, /FEATURE_SWITCHES_GLOBAL/);
  });
});
