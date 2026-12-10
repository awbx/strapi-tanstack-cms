/**
 * `cms-sync scaffold <content-type> [--form]`: routes (and a form) for one
 * content type, from the schema.json model. Writes new files only: an existing
 * file is skipped, never overwritten.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import type { Model } from '../cms-types/model.js'
import { formFile, formFileName } from './form.js'
import { findContentType, type PlanOptions, planScaffold, type ScaffoldPlan } from './plan.js'
import { detailRouteFile, detailRouteFileName, indexRouteFile, LOCALE_DIR, queriesFile } from './routes.js'

export interface ScaffoldFile {
  /** Relative to the client's src directory */
  path: string
  content: string
}

export interface ScaffoldOptions {
  form?: boolean
}

export function scaffoldFiles(plan: ScaffoldPlan, options: ScaffoldOptions = {}): ScaffoldFile[] {
  const dir = plan.kind === 'single' ? plan.name : plan.plural
  const files: ScaffoldFile[] = [{ path: `routes/${dir}/-queries.ts`, content: queriesFile(plan) }]
  if (plan.kind === 'collection') {
    files.push({ path: `routes/${LOCALE_DIR}/${plan.plural}.index.tsx`, content: indexRouteFile(plan) })
  }
  files.push({ path: `routes/${detailRouteFileName(plan)}`, content: detailRouteFile(plan) })
  if (options.form) files.push({ path: `components/forms/${formFileName(plan)}`, content: formFile(plan) })
  return files
}

export function planFor(models: Model[], ref: string, options: PlanOptions = {}): ScaffoldPlan {
  const model = findContentType(models, ref)
  if (!model) {
    const names = models.filter((m) => m.kind !== 'component').map((m) => m.singularName)
    throw new Error(`Unknown content type "${ref}". Content types: ${names.join(', ')}`)
  }
  return planScaffold(models, model, options)
}

/**
 * The content types the client's preview mode can load: in both the
 * `PreviewKind` union (lib/preview/preview.ts) and `documentQueries`
 * (lib/strapi/documents.ts, the detail routes' shared queries). Wiring a type
 * into preview edits those shared files (and Strapi's PREVIEW_PATHS), which
 * the scaffold never does; once a type is there, its scaffolded `bySlug`
 * loads drafts in preview mode like the hand-written routes.
 */
export async function readPreviewKinds(clientSrcDir: string): Promise<string[]> {
  const read = (file: string) => fs.readFile(path.join(clientSrcDir, file), 'utf-8').catch(() => '')
  const [preview, documents] = await Promise.all([read('lib/preview/preview.ts'), read('lib/strapi/documents.ts')])
  const union = /export type PreviewKind =([^\n]+)/.exec(preview)?.[1] ?? ''
  const kinds = [...union.matchAll(/'(\w+)'/g)].map((m) => m[1])
  const queries = documents.slice(documents.indexOf('export const documentQueries'))
  return kinds.filter((kind) => new RegExp(`^ {2}${kind}: \\(slug: string\\b`, 'm').test(queries))
}

export interface WriteResult {
  path: string
  status: 'created' | 'skipped' | 'would-create'
}

/** Writes the files under `clientSrcDir`; existing files are skipped. */
export async function writeScaffold(
  files: ScaffoldFile[],
  clientSrcDir: string,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<WriteResult[]> {
  const results: WriteResult[] = []
  for (const file of files) {
    const target = path.join(clientSrcDir, file.path)
    const exists = await fs.access(target).then(
      () => true,
      () => false,
    )
    if (exists) {
      results.push({ path: file.path, status: 'skipped' })
      continue
    }
    if (!dryRun) {
      await fs.mkdir(path.dirname(target), { recursive: true })
      // `wx`: fail rather than overwrite a file created in the meantime.
      await fs.writeFile(target, file.content, { encoding: 'utf-8', flag: 'wx' })
    }
    results.push({ path: file.path, status: dryRun ? 'would-create' : 'created' })
  }
  return results
}
