import { notFound, redirect } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'vitest'

import { captureWith, reportError, reportRequestError, shouldReport } from './index'

describe('reportError', () => {
  it('leaves the router control flow alone', () => {
    expect(shouldReport(notFound())).toBe(false)
    expect(shouldReport(redirect({ to: '/' }))).toBe(false)
    expect(shouldReport(new Error('boom'))).toBe(true)
  })

  it('reports with the SDK swapped in (the server one during SSR)', () => {
    const capture = vi.fn(() => 'event-1')
    captureWith(capture)
    const error = new Error('render failed')
    expect(reportError(error, { mechanism: 'ssr' })).toBe('event-1')
    expect(capture).toHaveBeenCalledWith(error, { tags: { mechanism: 'ssr' } })
  })
})

describe('reportRequestError', () => {
  it('tags the source and the key path, not its params', () => {
    const capture = vi.fn(() => 'event-2')
    captureWith(capture)
    const error = new Error('500')
    reportRequestError(error, 'query', ['get', '/articles', { params: { query: { page: 2 } } }])
    expect(capture).toHaveBeenCalledWith(error, { tags: { mechanism: 'query', api_path: 'get /articles' } })
  })
})
