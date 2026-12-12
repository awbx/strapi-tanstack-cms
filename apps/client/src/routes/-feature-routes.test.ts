/**
 * A disabled feature's pages answer 404: each route's guard reads the
 * runtime switches (@cms/shared, resolved from CMS_FEATURES_* when the server
 * starts and from /app-config in the browser). Here every switch is off.
 */
import { isNotFound } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@cms/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cms/shared')>()
  const off = actual.resolveFeatures({
    CMS_FEATURES_AUTH: '0',
    CMS_FEATURES_SEARCH: '0',
    CMS_FEATURES_FORMS: '0',
    CMS_FEATURES_NEWSLETTER: '0',
    CMS_FEATURES_WORKFLOW_EXAMPLE: '0', // workflow-example
  })
  return {
    ...actual,
    AUTH_FEATURES: off.auth,
    SEARCH_FEATURES: off.search,
    FORMS_FEATURES: off.forms,
    NEWSLETTER_FEATURES: off.newsletter,
    WORKFLOW_EXAMPLE_FEATURES: off.workflowExample, // workflow-example
  }
})

type Guarded = { options: { beforeLoad?: (...args: never[]) => unknown } }

function guardThrowsNotFound(route: Guarded) {
  try {
    route.options.beforeLoad?.()
  } catch (error) {
    return isNotFound(error)
  }
  return false
}

describe('routes of disabled features', () => {
  it('search, the newsletter pages and every /auth page are not found', async () => {
    const routes: Guarded[] = [
      (await import('./{-$locale}/search')).Route,
      (await import('./{-$locale}/newsletter.confirm')).Route,
      (await import('./{-$locale}/newsletter.unsubscribe')).Route,
      (await import('./{-$locale}/newsletter.confirmed')).Route,
      (await import('./auth/route')).Route,
    ]
    for (const route of routes) expect(guardThrowsNotFound(route)).toBe(true)
  })

  // workflow-example:begin
  it("the example workflow's pages are not found", async () => {
    expect(guardThrowsNotFound((await import('./_protected/requests/route')).Route)).toBe(true)
  })
  // workflow-example:end

  it("a form's page is not found", async () => {
    const { loadForm } = await import('@/features/forms/page')
    const error = await loadForm({} as never, 'contact', undefined, '/forms/contact').catch((caught: unknown) => caught)
    expect(isNotFound(error)).toBe(true)
  })

  it('the forms embed script and one-click unsubscribe answer 404', async () => {
    const embed = (await import('./forms/embed[.]js')).Route as unknown as { options: { server: { handlers: { GET: (ctx: { request: Request }) => Promise<Response> | Response } } } }
    const res = await embed.options.server.handlers.GET({ request: new Request('http://localhost/forms/embed.js') })
    expect(res.status).toBe(404)
    const unsubscribe = (await import('./api/newsletter/unsubscribe')).Route as unknown as typeof embed
    expect((await unsubscribe.options.server.handlers.GET({ request: new Request('http://localhost/api/newsletter/unsubscribe', { method: 'GET' }) })).status).toBe(404)
  })
})
