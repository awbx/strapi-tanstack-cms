// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { requestQueries } from '../queries'
import { backoffDelay, useEventSource } from './use-event-source'
import { useRequestLive } from './use-request-live'

/** A controllable EventSource: tests open it, send messages and fail it. */
class FakeEventSource {
  static instances: FakeEventSource[] = []
  readonly url: string
  readonly withCredentials: boolean
  closed = false
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  private listeners = new Map<string, ((event: MessageEvent) => void)[]>()

  constructor(url: string, init?: EventSourceInit) {
    this.url = url
    this.withCredentials = Boolean(init?.withCredentials)
    FakeEventSource.instances.push(this)
  }
  addEventListener(name: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener])
  }
  close() {
    this.closed = true
  }
  open() {
    this.onopen?.()
  }
  fail() {
    this.onerror?.()
  }
  emit(name: string, data: unknown) {
    for (const listener of this.listeners.get(name) ?? []) listener(new MessageEvent(name, { data: JSON.stringify(data) }))
  }
  static get latest() {
    return FakeEventSource.instances.at(-1)!
  }
}

const Impl = FakeEventSource as unknown as typeof EventSource

beforeEach(() => {
  FakeEventSource.instances = []
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('backoffDelay', () => {
  it('doubles from the first delay and stops at the cap', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((attempt) => backoffDelay(attempt, 1000, 30_000))).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000])
  })
})

describe('useEventSource', () => {
  it('connects with credentials, hands parsed messages to the handler for their event', () => {
    const status = vi.fn()
    const { result } = renderHook(() => useEventSource('/events', { events: { status }, EventSourceImpl: Impl }))
    expect(result.current).toBe('connecting')
    expect(FakeEventSource.latest.withCredentials).toBe(true)

    act(() => FakeEventSource.latest.open())
    expect(result.current).toBe('open')
    act(() => FakeEventSource.latest.emit('status', { status: 'in_review' }))
    expect(status).toHaveBeenCalledWith({ status: 'in_review' })
  })

  it('reconnects with a growing delay after errors, and starts over once connected', () => {
    const { result } = renderHook(() => useEventSource('/events', { events: { status: () => undefined }, EventSourceImpl: Impl, initialDelayMs: 100 }))
    const first = FakeEventSource.latest

    act(() => first.fail())
    expect(first.closed).toBe(true)
    expect(result.current).toBe('retrying')
    act(() => vi.advanceTimersByTime(99))
    expect(FakeEventSource.instances).toHaveLength(1)
    act(() => vi.advanceTimersByTime(1))
    expect(FakeEventSource.instances).toHaveLength(2)

    // Second failure in a row: twice the wait.
    act(() => FakeEventSource.latest.fail())
    act(() => vi.advanceTimersByTime(199))
    expect(FakeEventSource.instances).toHaveLength(2)
    act(() => vi.advanceTimersByTime(1))
    expect(FakeEventSource.instances).toHaveLength(3)

    // Connected: the next failure waits the first delay again.
    act(() => FakeEventSource.latest.open())
    expect(result.current).toBe('open')
    act(() => FakeEventSource.latest.fail())
    act(() => vi.advanceTimersByTime(100))
    expect(FakeEventSource.instances).toHaveLength(4)
  })

  it('closes on unmount and cancels a pending reconnect', () => {
    const { unmount } = renderHook(() => useEventSource('/events', { events: {}, EventSourceImpl: Impl, initialDelayMs: 100 }))
    act(() => FakeEventSource.latest.fail())
    unmount()
    act(() => vi.advanceTimersByTime(10_000))
    expect(FakeEventSource.instances).toHaveLength(1)

    const { unmount: unmountOpen } = renderHook(() => useEventSource('/events', { events: {}, EventSourceImpl: Impl }))
    const source = FakeEventSource.latest
    unmountOpen()
    expect(source.closed).toBe(true)
  })

  it('does nothing without a URL, and reports a browser without EventSource', () => {
    const { result } = renderHook(() => useEventSource(null, { events: {}, EventSourceImpl: Impl }))
    expect(result.current).toBe('idle')
    expect(FakeEventSource.instances).toHaveLength(0)

    const original = globalThis.EventSource
    // @ts-expect-error simulating a browser without SSE
    delete globalThis.EventSource
    try {
      const { result: unsupported } = renderHook(() => useEventSource('/events', { events: {} }))
      expect(unsupported.current).toBe('unsupported')
    } finally {
      globalThis.EventSource = original
    }
  })
})

describe('useRequestLive', () => {
  const request = {
    documentId: 'abc',
    status: 'submitted',
    lastNote: null,
    updatedAt: '2026-12-01T10:00:00.000Z',
    comments: [],
    access: 'owner',
  }

  function setup() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    const { queryKey } = requestQueries.detail('abc')
    queryClient.setQueryData(queryKey, { data: request } as never)
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    const read = () => (queryClient.getQueryData(queryKey) as unknown as { data: typeof request & { comments: { documentId: string }[] } }).data
    return { queryClient, wrapper, read, invalidate }
  }

  it('patches the cached request on a status change and announces it', () => {
    const { wrapper, read, invalidate } = setup()
    let announcement = ''
    function Probe() {
      announcement = useRequestLive('abc', { EventSourceImpl: Impl }).announcement
      return null
    }
    render(<Probe />, { wrapper })
    expect(FakeEventSource.latest.url).toBe('/api/strapi/workflow-example/requests/abc/events')

    // The message sent on connect repeats what is known: nothing changes.
    act(() => FakeEventSource.latest.emit('status', { status: 'submitted', lastNote: null, updatedAt: request.updatedAt }))
    expect(announcement).toBe('')
    expect(invalidate).not.toHaveBeenCalled()

    act(() => FakeEventSource.latest.emit('status', { status: 'changes_requested', lastNote: 'Add a room', updatedAt: '2026-12-01T11:00:00.000Z' }))
    expect(read()).toMatchObject({ status: 'changes_requested', lastNote: 'Add a room', updatedAt: '2026-12-01T11:00:00.000Z' })
    expect(announcement).toBe('Status changed to Changes requested.')
    // Refetched for the new history entry, and the list's badge.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: requestQueries.detail('abc').queryKey })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['get', '/workflow-example/requests'] })
  })

  it('appends a new comment once', () => {
    const { wrapper, read } = setup()
    renderHook(() => useRequestLive('abc', { EventSourceImpl: Impl }), { wrapper })
    const comment = { documentId: 'c1', body: 'Which projector?', authorType: 'staff', authorName: 'Sam', mine: false, createdAt: '2026-12-01T12:00:00.000Z' }
    act(() => FakeEventSource.latest.emit('comment', comment))
    act(() => FakeEventSource.latest.emit('comment', comment))
    expect(read().comments).toEqual([comment])
  })
})
