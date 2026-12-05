/**
 * A throwaway copy of apps/client to typecheck scaffolded code against: the
 * client's src and tsconfig in a temp directory, its node_modules linked, the
 * route tree regenerated with TanStack's generator (as `vite dev`/`build`
 * would), then the client's own tsc.
 */
import { execFile } from 'node:child_process'
import * as fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import * as os from 'node:os'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { ROOT } from '../src/cms-types/paths.js'

export const CLIENT_DIR = path.join(ROOT, 'apps/client')

export interface TempClient {
  dir: string
  src: string
  /** Rewrites src/routeTree.gen.ts from src/routes. */
  generateRouteTree(): Promise<void>
  /** The client's `tsc --noEmit`: exit code and output. */
  typecheck(): Promise<{ code: number; output: string }>
  remove(): Promise<void>
}

/** Lines after the route tree itself: TanStack Start's `Register` (kept from the committed file). */
async function routeTreeFooter(): Promise<string> {
  const tree = await fs.readFile(path.join(CLIENT_DIR, 'src/routeTree.gen.ts'), 'utf-8')
  const marker = '._addFileTypes<FileRouteTypes>()\n'
  const at = tree.indexOf(marker)
  if (at < 0) throw new Error('routeTree.gen.ts: no route tree end marker')
  return tree.slice(at + marker.length).replace(/^\n+/, '').trimEnd()
}

/** The part of @tanstack/router-generator used here. */
interface RouterGenerator {
  getConfig(inline: Record<string, unknown>, configDirectory: string): unknown
  Generator: new (opts: { config: unknown; root: string; writeRouteFiles?: boolean }) => { run(): Promise<void> }
}

async function loadGenerator(): Promise<RouterGenerator> {
  // A dependency of the client's router plugin, resolved from there.
  const fromClient = createRequire(path.join(CLIENT_DIR, 'package.json'))
  const plugin = createRequire(fromClient.resolve('@tanstack/router-plugin/package.json'))
  const entry = plugin.resolve('@tanstack/router-generator')
  return (await import(pathToFileURL(entry).href)) as RouterGenerator
}

export async function createTempClient(): Promise<TempClient> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cms-scaffold-'))
  const src = path.join(dir, 'src')
  await fs.cp(path.join(CLIENT_DIR, 'src'), src, { recursive: true })
  // The configs are part of the client's tsc program (and bring in Node's types).
  for (const file of ['tsconfig.json', 'vite.config.ts', 'vitest.config.ts']) {
    await fs.copyFile(path.join(CLIENT_DIR, file), path.join(dir, file))
  }
  await fs.symlink(path.join(CLIENT_DIR, 'node_modules'), path.join(dir, 'node_modules'), 'dir')
  const footer = await routeTreeFooter()

  return {
    dir,
    src,
    async generateRouteTree() {
      const { Generator, getConfig } = await loadGenerator()
      const config = getConfig(
        {
          target: 'react',
          routesDirectory: path.join(src, 'routes'),
          generatedRouteTree: path.join(src, 'routeTree.gen.ts'),
          routeTreeFileFooter: [footer],
          disableLogging: true,
          // The generator writes here, then renames into src/. Inside the temp
          // client, so the rename never crosses filesystems (CI's /tmp is not
          // on the same device as the checkout: EXDEV).
          tmpDir: path.join(dir, '.tanstack', 'tmp'),
        },
        dir,
      )
      await new Generator({ config, root: dir, writeRouteFiles: false }).run()
    },
    async typecheck() {
      const tsc = path.join(CLIENT_DIR, 'node_modules/typescript/bin/tsc')
      try {
        const { stdout, stderr } = await promisify(execFile)(process.execPath, [tsc, '--noEmit', '-p', dir], {
          maxBuffer: 16 * 1024 * 1024,
        })
        return { code: 0, output: stdout + stderr }
      } catch (error) {
        const e = error as { code?: number; stdout?: string; stderr?: string }
        return { code: typeof e.code === 'number' ? e.code : 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}` }
      }
    },
    async remove() {
      await fs.rm(dir, { recursive: true, force: true })
    },
  }
}
