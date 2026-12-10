/*
 * Timing of the top loading bar, kept free of React so it can be tested with
 * fake timers. `start()` / `done()` are called when the router becomes busy /
 * idle; the machine reports every change of state through `onChange`.
 *
 *   idle --start--> waiting --delay--> loading --done--> completing --> fading --> idle
 *                      \--done (fast nav, never shown)--> idle
 *   completing/fading --start--> loading (restart from the beginning)
 */

export type TopLoaderPhase = 'idle' | 'waiting' | 'loading' | 'completing' | 'fading'

export interface TopLoaderState {
  phase: TopLoaderPhase
  /** 0..1, the bar's scaleX. */
  progress: number
  visible: boolean
  /** Progress jumped backwards (restart): render it without a transition. */
  instant: boolean
}

export interface TopLoaderOptions {
  /** Navigations shorter than this never show the bar. */
  delay?: number
  /** Interval between trickle steps while loading. */
  trickleInterval?: number
  /** How long the bar stays at 100% before fading. */
  completeDuration?: number
  /** Fade-out duration, after which the bar resets. */
  fadeDuration?: number
  /** False under prefers-reduced-motion: show a full, static bar instead. */
  trickle?: boolean
}

export const TOP_LOADER_START = 0.08
export const TOP_LOADER_CEILING = 0.9

export const IDLE: TopLoaderState = { phase: 'idle', progress: 0, visible: false, instant: true }

/** Next trickle step: big steps early, slowing as it nears the ceiling. */
export function trickleStep(progress: number): number {
  const step = (TOP_LOADER_CEILING - progress) * 0.12
  return Math.min(TOP_LOADER_CEILING, progress + Math.max(step, 0.002))
}

export function createTopLoaderMachine(
  onChange: (state: TopLoaderState) => void,
  options: TopLoaderOptions = {},
) {
  const {
    delay = 150,
    trickleInterval = 250,
    completeDuration = 200,
    fadeDuration = 300,
    trickle = true,
  } = options

  let state: TopLoaderState = IDLE
  let timer: ReturnType<typeof setTimeout> | undefined
  let interval: ReturnType<typeof setInterval> | undefined

  const set = (next: TopLoaderState) => {
    state = next
    onChange(state)
  }
  const clearTimers = () => {
    clearTimeout(timer)
    clearInterval(interval)
    timer = undefined
    interval = undefined
  }

  const show = () => {
    clearTimers()
    // Restart while finishing: drop back to the start without animating.
    set({
      phase: 'loading',
      progress: trickle ? TOP_LOADER_START : 1,
      visible: true,
      instant: state.progress > TOP_LOADER_START || !trickle,
    })
    if (!trickle) return
    interval = setInterval(() => {
      set({ ...state, progress: trickleStep(state.progress), instant: false })
    }, trickleInterval)
  }

  return {
    getState: () => state,

    start() {
      if (state.phase === 'waiting' || state.phase === 'loading') return
      if (state.phase === 'completing' || state.phase === 'fading') return show()
      set({ ...IDLE, phase: 'waiting' })
      timer = setTimeout(show, delay)
    },

    done() {
      if (state.phase === 'waiting') {
        clearTimers()
        return set(IDLE)
      }
      if (state.phase !== 'loading') return
      clearTimers()
      set({ phase: 'completing', progress: 1, visible: true, instant: !trickle })
      timer = setTimeout(() => {
        set({ ...state, phase: 'fading', visible: false })
        timer = setTimeout(() => set(IDLE), fadeDuration)
      }, trickle ? completeDuration : 0)
    },

    dispose() {
      clearTimers()
    },
  }
}
