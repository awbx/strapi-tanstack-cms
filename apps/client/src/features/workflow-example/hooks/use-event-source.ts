import { useEffect, useRef, useState } from 'react'

export type EventSourceState = 'idle' | 'connecting' | 'open' | 'retrying' | 'unsupported'

export interface UseEventSourceOptions {
  /** Handlers by SSE event name (`event: status` → `status`), called with the parsed JSON `data`. */
  events: Record<string, (data: unknown) => void>
  /** First retry delay; doubles on each failure in a row. */
  initialDelayMs?: number
  maxDelayMs?: number
  /** For tests. Defaults to the browser's EventSource. */
  EventSourceImpl?: typeof EventSource
}

/** Delay before the `attempt`-th reconnect (0-based): exponential, capped. */
export function backoffDelay(attempt: number, initialDelayMs = 1000, maxDelayMs = 30_000) {
  return Math.min(maxDelayMs, initialDelayMs * 2 ** attempt)
}

function parse(data: string): unknown {
  try {
    return JSON.parse(data)
  } catch {
    return data
  }
}

/**
 * A Server-Sent Events subscription for the life of the component (or until
 * `url` is null). The browser's own retry gives up on an HTTP error, so every
 * error closes the source and this hook reconnects with a capped exponential
 * backoff, reset once a connection opens. Closed on unmount.
 */
export function useEventSource(url: string | null, { events, initialDelayMs = 1000, maxDelayMs = 30_000, EventSourceImpl }: UseEventSourceOptions) {
  const [state, setState] = useState<EventSourceState>('idle')
  // Latest handlers without reconnecting when they change.
  const handlers = useRef(events)
  handlers.current = events
  const names = Object.keys(events).sort().join(',')

  useEffect(() => {
    if (!url) {
      setState('idle')
      return
    }
    const Impl = EventSourceImpl ?? (typeof EventSource === 'undefined' ? undefined : EventSource)
    if (!Impl) {
      setState('unsupported')
      return
    }

    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempt = 0
    let stopped = false

    const connect = () => {
      setState(attempt === 0 ? 'connecting' : 'retrying')
      const current = new Impl(url, { withCredentials: true })
      source = current
      current.onopen = () => {
        attempt = 0
        setState('open')
      }
      current.onerror = () => {
        current.close()
        if (stopped) return
        setState('retrying')
        timer = setTimeout(connect, backoffDelay(attempt, initialDelayMs, maxDelayMs))
        attempt += 1
      }
      for (const name of names.split(',').filter(Boolean)) {
        current.addEventListener(name, (event) => handlers.current[name]?.(parse((event as MessageEvent<string>).data)))
      }
    }

    connect()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      source?.close()
    }
  }, [url, names, initialDelayMs, maxDelayMs, EventSourceImpl])

  return state
}
