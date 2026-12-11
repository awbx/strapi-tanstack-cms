import { describe, expect, it } from 'vitest'

import { PUBLIC_ERROR_MESSAGE, publicErrorAdapter } from './dehydrated-error'

describe('publicErrorAdapter (security audit: server error messages in the page)', () => {
  it('sends a generic message to the browser in production, keeping an expected status', () => {
    const adapter = publicErrorAdapter({ production: true, server: true })
    const error = new Error('connect ECONNREFUSED 10.0.3.7:1337 (strapi.internal)')
    expect(adapter.test(error)).toBe(true)
    const sent = adapter.toSerializable(error)
    expect(JSON.stringify(sent)).not.toContain('ECONNREFUSED')
    expect(sent).toEqual({ message: PUBLIC_ERROR_MESSAGE })

    const notFound = Object.assign(new Error('Strapi: entry 42 of api::page.page not found'), { status: 404 })
    expect(adapter.toSerializable(notFound)).toEqual({ message: PUBLIC_ERROR_MESSAGE, status: 404 })
    const rebuilt = adapter.fromSerializable({ message: PUBLIC_ERROR_MESSAGE, status: 404 })
    expect(rebuilt).toBeInstanceOf(Error)
    expect((rebuilt as Error & { status?: number }).status).toBe(404)
  })

  it('keeps the real message in development (the error page shows it)', () => {
    expect(publicErrorAdapter({ production: false, server: true }).test(new Error('x'))).toBe(false)
    expect(publicErrorAdapter({ production: true, server: false }).test(new Error('x'))).toBe(false)
  })
})
