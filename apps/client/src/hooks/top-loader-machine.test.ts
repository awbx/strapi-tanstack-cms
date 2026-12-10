import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTopLoaderMachine,
  TOP_LOADER_CEILING,
  TOP_LOADER_START,
  type TopLoaderState,
} from './top-loader-machine'

function setup(options: Parameters<typeof createTopLoaderMachine>[1] = {}) {
  const changes: TopLoaderState[] = []
  const machine = createTopLoaderMachine((s) => changes.push(s), options)
  return { machine, changes }
}

describe('top loader machine', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('never shows the bar for navigations faster than the delay', () => {
    const { machine, changes } = setup()
    machine.start()
    vi.advanceTimersByTime(149)
    machine.done()
    vi.advanceTimersByTime(2000)
    expect(changes.some((s) => s.visible)).toBe(false)
    expect(machine.getState()).toMatchObject({ phase: 'idle', visible: false })
  })

  it('shows after the delay and trickles toward the ceiling without reaching 100%', () => {
    const { machine } = setup()
    machine.start()
    vi.advanceTimersByTime(150)
    expect(machine.getState()).toMatchObject({ phase: 'loading', visible: true, progress: TOP_LOADER_START })

    let last = machine.getState().progress
    vi.advanceTimersByTime(250)
    expect(machine.getState().progress).toBeGreaterThan(last)
    last = machine.getState().progress

    vi.advanceTimersByTime(60_000)
    const { progress } = machine.getState()
    expect(progress).toBeGreaterThan(last)
    expect(progress).toBeLessThanOrEqual(TOP_LOADER_CEILING)
    expect(progress).toBeGreaterThan(0.85)
  })

  it('completes to 100%, fades out, then resets', () => {
    const { machine } = setup()
    machine.start()
    vi.advanceTimersByTime(600)
    machine.done()
    expect(machine.getState()).toMatchObject({ phase: 'completing', progress: 1, visible: true })

    vi.advanceTimersByTime(200)
    expect(machine.getState()).toMatchObject({ phase: 'fading', progress: 1, visible: false })

    vi.advanceTimersByTime(300)
    expect(machine.getState()).toMatchObject({ phase: 'idle', progress: 0, visible: false })
  })

  it('restarts cleanly when a navigation begins while finishing', () => {
    const { machine } = setup()
    machine.start()
    vi.advanceTimersByTime(600)
    machine.done()
    vi.advanceTimersByTime(250) // fading

    machine.start()
    // Shown again at once (the bar is already on screen), from the start, without animating backwards.
    expect(machine.getState()).toMatchObject({
      phase: 'loading',
      visible: true,
      progress: TOP_LOADER_START,
      instant: true,
    })

    // The old fade timer must not hide the new navigation's bar.
    vi.advanceTimersByTime(1000)
    expect(machine.getState()).toMatchObject({ phase: 'loading', visible: true })
    expect(machine.getState().progress).toBeGreaterThan(TOP_LOADER_START)
  })

  it('ignores repeated start and stray done calls', () => {
    const { machine, changes } = setup()
    machine.done()
    expect(changes).toHaveLength(0)
    machine.start()
    machine.start()
    vi.advanceTimersByTime(150)
    expect(changes.filter((s) => s.phase === 'loading' && s.progress === TOP_LOADER_START)).toHaveLength(1)
  })

  it('under reduced motion shows a static full bar and hides it without trickling', () => {
    const { machine, changes } = setup({ trickle: false })
    machine.start()
    vi.advanceTimersByTime(150)
    expect(machine.getState()).toMatchObject({ phase: 'loading', visible: true, progress: 1, instant: true })
    const count = changes.length
    vi.advanceTimersByTime(5000)
    expect(changes).toHaveLength(count)

    machine.done()
    vi.advanceTimersByTime(0)
    expect(machine.getState().visible).toBe(false)
  })

  it('dispose cancels pending timers', () => {
    const { machine, changes } = setup()
    machine.start()
    machine.dispose()
    vi.advanceTimersByTime(5000)
    expect(changes.some((s) => s.visible)).toBe(false)
  })
})
