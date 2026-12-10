/**
 * Scaffolded code typechecks in the client: a temp copy of apps/client with
 * the hand-written article and event routes replaced by scaffolded ones (with
 * preview mode, like the hand-written ones), and
 * every other content type scaffolded with --form (category, lead form
 * submission: no slug, global: single type, page: required component), route
 * tree regenerated, then the client's tsc. Zero errors, no `any`.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readModels } from '../src/cms-types/model.js'
import { planFor, readPreviewKinds, scaffoldFiles, writeScaffold } from '../src/scaffold/index.js'
import { createTempClient, type TempClient } from './temp-client.js'

const TYPES = ['article', 'event', 'category', 'lead-form-submission', 'global', 'page']
const LOC = '{-$locale}'
const HAND_WRITTEN = [
  'articles',
  `${LOC}/articles.index.tsx`,
  `${LOC}/articles.$articleSlug.tsx`,
  'events',
  `${LOC}/events.index.tsx`,
  `${LOC}/events.$eventSlug.tsx`,
]

describe('scaffolded code in a temp client', () => {
  let client: TempClient
  const written: string[] = []

  beforeAll(async () => {
    client = await createTempClient()
    for (const entry of HAND_WRITTEN) await fs.rm(path.join(client.src, 'routes', entry), { recursive: true })
    const models = await readModels()
    // article, event and page are wired into preview mode: their bySlug takes the preview state.
    const previewKinds = await readPreviewKinds(client.src)
    for (const type of TYPES) {
      const results = await writeScaffold(scaffoldFiles(planFor(models, type, { previewKinds }), { form: true }), client.src)
      for (const r of results) {
        expect(r.status, r.path).toBe('created')
        written.push(r.path)
      }
    }
    await client.generateRouteTree()
  }, 60_000)

  afterAll(async () => {
    await client?.remove()
  })

  it('registers the new routes', async () => {
    const tree = await fs.readFile(path.join(client.src, 'routeTree.gen.ts'), 'utf-8')
    for (const id of ['/categories/', '/categories/$categorySlug', '/lead-form-submissions/$leadFormSubmissionId', '/global', '/pages/$pageSlug']) {
      expect(tree).toContain(`'/${LOC}${id}'`)
    }
  })

  it('typechecks with the client tsconfig: zero errors', async () => {
    const { code, output } = await client.typecheck()
    expect(output.replaceAll(client.dir + path.sep, '')).toBe('')
    expect(code).toBe(0)
  }, 180_000)

  it('has no `any`', async () => {
    for (const file of written) {
      const text = await fs.readFile(path.join(client.src, file), 'utf-8')
      expect(text, file).not.toMatch(/\bany\b/)
    }
  })
})
