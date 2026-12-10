import { useEffect, useRef, useState } from 'react'
import {
  createTopLoaderMachine,
  IDLE,
  type TopLoaderOptions,
  type TopLoaderState,
} from './top-loader-machine'

/** Drives the top-loader machine from a boolean "busy" signal. */
export function useTopLoader(busy: boolean, options: TopLoaderOptions = {}): TopLoaderState {
  const [state, setState] = useState<TopLoaderState>(IDLE)
  const machine = useRef<ReturnType<typeof createTopLoaderMachine> | null>(null)
  const { delay, trickleInterval, completeDuration, fadeDuration, trickle } = options

  useEffect(() => {
    const m = createTopLoaderMachine(setState, {
      delay,
      trickleInterval,
      completeDuration,
      fadeDuration,
      trickle,
    })
    machine.current = m
    return () => {
      m.dispose()
      machine.current = null
      setState(IDLE)
    }
  }, [delay, trickleInterval, completeDuration, fadeDuration, trickle])

  // Declared after the effect above, so a new machine sees the current signal.
  useEffect(() => {
    if (busy) machine.current?.start()
    else machine.current?.done()
  }, [busy, trickle])

  return state
}
