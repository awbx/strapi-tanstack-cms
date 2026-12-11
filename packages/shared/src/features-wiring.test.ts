/**
 * Every feature switch reaches every build that inlines it. The client
 * inlines `process.env.CMS_FEATURES_*` at build time (vite.config.ts), so a
 * switch missing from a Dockerfile's ARGs, compose's build args or turbo's
 * globalEnv is silently ignored there (AGENTS.md, "Feature switches").
 * Reads the repository's files; no build.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]);

/** The switches features.ts reads (`process.env.CMS_FEATURES_X`, literal). */
const SWITCHES = sorted(matches(read('packages/shared/src/features.ts'), /process\.env\.(CMS_FEATURES_\w+)/g));

const args = (dockerfile: string) => sorted(matches(dockerfile, /^ARG (\w+)/gm));
const switchArgs = (dockerfile: string) => args(dockerfile).filter((name) => name.startsWith('CMS_FEATURES_'));
/** `CMS_FEATURES_X="$CMS_FEATURES_X"`: the ARG handed to the build command. */
const passed = (dockerfile: string) =>
  sorted(matches(dockerfile, /^\s*(CMS_FEATURES_\w+)="\$(\w+)"/gm));

/** A compose service's `build.args` keys (2-space indented services). */
const composeBuildArgs = (compose: string, service: string) => {
  const start = compose.indexOf(`\n  ${service}:\n`);
  assert.ok(start >= 0, `service ${service} in docker-compose.yml`);
  const rest = compose.slice(start + 1);
  const end = rest.slice(1).search(/\n  [\w-]+:\n/);
  const block = end < 0 ? rest : rest.slice(0, end + 1);
  const argsBlock = block.match(/\n {6}args:\n((?: {8}.*\n| *#.*\n)*)/);
  assert.ok(argsBlock, `${service}.build.args in docker-compose.yml`);
  return sorted(matches(argsBlock[1], /^ {8}(\w+):/gm));
};

/** ARGs only one of a Dockerfile pair has, on purpose. */
const ONLY_IN_DOCKERFILE = ['PNPM_VERSION', 'PNPM_CACHE_SCOPE'];
const ONLY_IN_AXIS = ['NPM_CONFIG_REGISTRY', 'COREPACK_NPM_REGISTRY', 'TURBO_API', 'TURBO_TEAM'];

describe('feature switch wiring', () => {
  it('features.ts reads the switches (sanity)', () => {
    assert.ok(SWITCHES.includes('CMS_FEATURES_AUTH'), SWITCHES.join(' '));
    assert.ok(SWITCHES.length >= 5, SWITCHES.join(' '));
  });

  it('turbo.json globalEnv lists every switch', () => {
    const turbo = JSON.parse(read('turbo.json')) as { globalEnv: string[] };
    assert.deepEqual(sorted(turbo.globalEnv.filter((name) => name.startsWith('CMS_FEATURES_'))), SWITCHES);
  });

  it("the client's vite config defines every switch", () => {
    const vite = read('apps/client/vite.config.ts');
    assert.deepEqual(sorted(matches(vite, /'process\.env\.(CMS_FEATURES_\w+)'/g)), SWITCHES);
  });

  for (const file of ['apps/client/Dockerfile', 'apps/client/Dockerfile.axis']) {
    it(`${file} takes every switch as an ARG and passes it to the build`, () => {
      const dockerfile = read(file);
      assert.deepEqual(switchArgs(dockerfile), SWITCHES);
      assert.deepEqual(passed(dockerfile), SWITCHES);
    });
  }

  it("docker-compose.yml passes every switch to the client's build", () => {
    assert.deepEqual(
      composeBuildArgs(read('docker-compose.yml'), 'client').filter((name) => name.startsWith('CMS_FEATURES_')),
      SWITCHES,
    );
  });

  it("Strapi's Dockerfiles and compose take the same switches", () => {
    const dockerfile = read('apps/strapi/Dockerfile');
    const axis = read('apps/strapi/Dockerfile.axis');
    const strapiSwitches = switchArgs(dockerfile);
    assert.ok(strapiSwitches.every((name) => SWITCHES.includes(name)), strapiSwitches.join(' '));
    assert.deepEqual(switchArgs(axis), strapiSwitches);
    assert.deepEqual(passed(dockerfile), strapiSwitches);
    assert.deepEqual(passed(axis), strapiSwitches);
    assert.deepEqual(
      composeBuildArgs(read('docker-compose.yml'), 'strapi').filter((name) => name.startsWith('CMS_FEATURES_')),
      strapiSwitches,
    );
  });

  for (const app of ['client', 'strapi']) {
    it(`apps/${app}/Dockerfile and Dockerfile.axis declare the same build ARGs`, () => {
      const own = args(read(`apps/${app}/Dockerfile`)).filter((name) => !ONLY_IN_DOCKERFILE.includes(name));
      const axis = args(read(`apps/${app}/Dockerfile.axis`)).filter((name) => !ONLY_IN_AXIS.includes(name));
      assert.deepEqual(axis, own);
    });
  }
});
