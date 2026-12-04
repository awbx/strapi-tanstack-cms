// Builds a workspace package twice with tsc: ESM (+ .d.ts) into dist/esm for
// Vite and the client, CommonJS into dist/cjs for Strapi, whose compiled
// TypeScript runs as CommonJS and require()s workspace packages.
//
// Run from the package folder: `node ../../scripts/build-dual.mjs`.
// Expects tsconfig.json (ESM) and tsconfig.cjs.json (CommonJS) there.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const cwd = process.cwd();
const require = createRequire(join(cwd, 'package.json'));
const tsc = require.resolve('typescript/bin/tsc');

rmSync(join(cwd, 'dist'), { recursive: true, force: true });
for (const project of ['tsconfig.json', 'tsconfig.cjs.json']) {
  execFileSync(process.execPath, [tsc, '-p', project], { cwd, stdio: 'inherit' });
}

// The package is "type": "module"; this marks dist/cjs as CommonJS for Node.
const cjs = join(cwd, 'dist', 'cjs');
mkdirSync(cjs, { recursive: true });
writeFileSync(join(cjs, 'package.json'), `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`);
