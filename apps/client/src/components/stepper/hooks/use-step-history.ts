import type { State } from '@formity/react'
import type { ParserMap } from 'nuqs'
import { useRouter } from '@tanstack/react-router'
import { type RefObject, useCallback, useEffect, useRef } from 'react'

import type { StepperHandle, StepRender } from '../types'
import { useStepLocation } from './use-step-param'

/** Enough for any realistic back/forward run, without hoarding whole flows. */
const MAX_SNAPSHOTS = 50

function mirrorKey(storageKey: string) {
  return `${storageKey}:history`
}

/**
 * Identifies a flow position. The path alone is not enough: every loop
 * iteration sits at the same path, only the number of points tells them apart.
 */
function positionKey(state: State) {
  return `${state.points.length}:${JSON.stringify(state.points.at(-1)?.path ?? [])}`
}

interface Mirror {
  snapshots: Record<string, State>
  loops: Record<string, string>
}

function readMirror(storageKey: string, normalize: (state: State) => State) {
  const empty = { snapshots: new Map<string, State>(), loops: new Map<string, string>() }
  try {
    const raw = window.sessionStorage.getItem(mirrorKey(storageKey))
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<Mirror>
    return {
      snapshots: new Map(Object.entries(parsed.snapshots ?? {}).map(([token, state]) => [token, normalize(state)])),
      loops: new Map(Object.entries(parsed.loops ?? {})),
    }
  } catch {
    return empty
  }
}

function writeMirror(storageKey: string, snapshots: Map<string, State>, loops: Map<string, string>) {
  try {
    const mirror: Mirror = { snapshots: Object.fromEntries(snapshots), loops: Object.fromEntries(loops) }
    window.sessionStorage.setItem(mirrorKey(storageKey), JSON.stringify(mirror))
  } catch {
    // Quota or denied storage: back/forward falls back to Formity's own `back`.
  }
}

/**
 * Call whenever the draft is discarded: the URL still carries the old token,
 * and a leftover snapshot would drag the reset flow back to that position.
 */
export function clearHistoryMirror(storageKey: string) {
  try {
    window.sessionStorage.removeItem(mirrorKey(storageKey))
  } catch {
    // Nothing was written.
  }
}

interface Options<TId extends string> {
  /** Changes every render; the publish effect re-checks on all of them. */
  render: StepRender<TId>
  /** Every id the flow renders (steps and loop positions), for the `step` param. */
  stepIds: readonly TId[]
  handle: RefObject<StepperHandle<TId> | null>
  resume: State | null
  /** The draft key; the history mirror is namespaced under it. */
  storageKey: string
  /**
   * For loop positions: a key naming the iteration on screen (`member:2`), or
   * null. Lets the page revisit an iteration, which has no jump id.
   */
  loopKeyOf?: (id: TId, state: State) => string | null
  /** Patches snapshots restored from session storage (new fields' defaults). */
  normalize?: (state: State) => State
  /** The page's own URL state kept next to `step` and `at` (see useStepLocation). */
  keep?: ParserMap
  /** Values for `keep`'s keys, written with each new step entry (a draft id created on the way). */
  keepValues?: Record<string, unknown>
}

const identity = (state: State) => state

/**
 * Browser history for a flow. Each position becomes a history entry with an
 * opaque token and the matching State snapshot; browser back/forward replays
 * the snapshot through `handle.restore`. Survives a reload (session storage).
 */
export function useStepHistory<TId extends string>({
  render,
  stepIds,
  handle,
  resume,
  storageKey,
  loopKeyOf,
  normalize = identity,
  keep,
  keepValues,
}: Options<TId>) {
  const [location, setLocation] = useStepLocation(stepIds, keep)

  const snapshots = useRef<Map<string, State>>(new Map())
  const loopTokens = useRef<Map<string, string>>(new Map())
  const token = useRef<string | null>(null)
  const latest = useRef<State | null>(resume)
  const publishedPosition = useRef<string | null>(null)
  // Set while a browser navigation is applied, so it is not published again.
  const adopting = useRef(false)
  // The first entry replaced the page's own; stepping back from it would leave the app.
  const firstToken = useRef<string | null>(null)
  const steppingBack = useRef(false)
  const seq = useRef(0)
  const prefix = useRef('')
  if (!prefix.current) prefix.current = Math.random().toString(36).slice(2, 8)

  const hydrated = useRef(false)
  if (!hydrated.current && typeof window !== 'undefined') {
    hydrated.current = true
    const mirror = readMirror(storageKey, normalize)
    snapshots.current = mirror.snapshots
    loopTokens.current = mirror.loops
  }

  const remember = useCallback((key: string, state: State) => {
    snapshots.current.set(key, state)
    while (snapshots.current.size > MAX_SNAPSHOTS) {
      const oldest = snapshots.current.keys().next().value
      if (oldest === undefined) break
      snapshots.current.delete(oldest)
    }
  }, [])

  /**
   * Keeps the current entry's snapshot current (so Back returns a step with
   * its later edits), but only while the state still describes that entry: a
   * newly mounted step reports itself before its token is minted.
   */
  const track = useCallback((state: State) => {
    latest.current = state
    if (token.current && positionKey(state) === publishedPosition.current) {
      snapshots.current.set(token.current, state)
    }
  }, [])

  const router = useRouter()
  const goBack = useCallback(() => {
    if (!token.current || token.current === firstToken.current) {
      steppingBack.current = true
      return false
    }
    router.history.back()
    return true
  }, [router])

  // Browser back/forward: replay the entry's snapshot.
  useEffect(() => {
    const at = location.at
    if (!at || at === token.current) return
    const snapshot = snapshots.current.get(at)
    if (!snapshot) return

    token.current = at
    adopting.current = true
    // Position from the entry, field memory from the present (as Formity's `back` does).
    handle.current?.restore({ points: snapshot.points, memory: latest.current?.memory ?? snapshot.memory })
  }, [location.at, handle])

  // Publishes an entry whenever the position changes (render.id alone misses loop iterations).
  useEffect(() => {
    const state = latest.current
    if (!state) return

    const position = positionKey(state)
    if (position === publishedPosition.current) return
    publishedPosition.current = position

    if (adopting.current) {
      adopting.current = false
      return
    }

    seq.current += 1
    const next = `${prefix.current}${seq.current}`
    token.current = next
    remember(next, state)

    const loopKey = loopKeyOf?.(render.id, state)
    if (loopKey) loopTokens.current.set(loopKey, next)

    writeMirror(storageKey, snapshots.current, loopTokens.current)

    // Replace for the page's own entry and for a fallback `back()` (a backward move).
    const replace = seq.current === 1 || steppingBack.current
    if (replace) firstToken.current = next
    else firstToken.current ??= next
    steppingBack.current = false

    void setLocation({ ...keepValues, step: render.id, at: next }, { history: replace ? 'replace' : 'push' })
  }, [render, setLocation, remember, storageKey, loopKeyOf, keepValues])

  /** Revisits a loop iteration by pushing the history entry it owned. */
  const goToLoopStep = useCallback(
    (loopKey: string) => {
      const target = loopTokens.current.get(loopKey)
      if (!target || !snapshots.current.has(target) || target === token.current) return false
      const step = location.step ?? render.id
      void setLocation({ step, at: target }, { history: 'push' })
      return true
    },
    [setLocation, location.step, render.id],
  )

  return {
    location,
    track,
    goBack,
    goToLoopStep,
    canVisitLoopStep: useCallback((loopKey: string) => snapshots.current.has(loopTokens.current.get(loopKey) ?? ''), []),
    hasSnapshot: useCallback((at: string) => snapshots.current.has(at), []),
  }
}
