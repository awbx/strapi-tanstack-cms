/**
 * Cloudflare Turnstile, rendered only when the runtime config has
 * PUBLIC_TURNSTILE_SITE_KEY (src/lib/app-config.ts). Reports its token (or
 * undefined when it expires or fails); `reset()` asks for a new one, since a
 * token works once.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'

import { runtimeConfig } from '@/lib/app-config'

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface TurnstileApi {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | undefined
function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile)
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not load')))
    script.onerror = () => {
      loading = undefined
      reject(new Error('Turnstile did not load'))
    }
    document.head.appendChild(script)
  })
  return loading
}

export interface TurnstileHandle {
  reset: () => void
}

/** Whether the widget is configured (client only). */
export function useTurnstileSiteKey() {
  const [siteKey, setSiteKey] = useState<string>()
  useEffect(() => setSiteKey(runtimeConfig().PUBLIC_TURNSTILE_SITE_KEY), [])
  return siteKey
}

export const Turnstile = forwardRef<TurnstileHandle, { siteKey: string; onToken: (token: string | undefined) => void }>(
  function Turnstile({ siteKey, onToken }, ref) {
    const container = useRef<HTMLDivElement>(null)
    const widget = useRef<string>(undefined)
    const callback = useRef(onToken)
    callback.current = onToken

    useImperativeHandle(ref, () => ({
      reset() {
        callback.current(undefined)
        if (widget.current) window.turnstile?.reset(widget.current)
      },
    }))

    useEffect(() => {
      let cancelled = false
      loadTurnstile()
        .then((api) => {
          if (cancelled || !container.current) return
          widget.current = api.render(container.current, {
            sitekey: siteKey,
            callback: (token: string) => callback.current(token),
            'expired-callback': () => callback.current(undefined),
            'error-callback': () => callback.current(undefined),
          })
        })
        .catch(() => callback.current(undefined))
      return () => {
        cancelled = true
        if (widget.current) window.turnstile?.remove(widget.current)
        widget.current = undefined
      }
    }, [siteKey])

    return <div ref={container} className="min-h-[65px]" />
  },
)
