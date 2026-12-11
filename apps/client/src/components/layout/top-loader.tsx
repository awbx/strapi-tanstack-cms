import { useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useTopLoader } from '@/hooks/use-top-loader'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const mql = window.matchMedia(REDUCED_MOTION)
    const onChange = () => setReduced(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/*
 * A thin progress bar at the top of the viewport while the router loads a
 * navigation (links, search-param changes through nuqs, router.invalidate()).
 * Driven by the router's state, not by query fetches. Client only: renders
 * nothing until mounted, so the server markup never differs.
 */
export function TopLoader() {
  // router.invalidate() reloads in the background (status stays 'idle' while
  // the stale matches are shown), so also watch the matches' own loaders.
  const busy = useRouterState({
    select: (s) => s.status === 'pending' || s.isLoading || s.matches.some((m) => m.isFetching !== false),
  })
  const reducedMotion = usePrefersReducedMotion()
  const { progress, visible, instant } = useTopLoader(busy, { trickle: !reducedMotion })
  const [mounted, setMounted] = useState(false)
  const t = useT()
  useEffect(() => setMounted(true), [])

  if (!mounted) return null

  const motion = !instant && 'motion-safe:duration-200 motion-safe:ease-out'

  return (
    <div
      role="progressbar"
      aria-label={t('nav.loadingPage')}
      aria-hidden={!visible}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={visible ? Math.round(progress * 100) : undefined}
      className={cn(
        // Above the sticky navbar (z-50).
        'pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]',
        visible ? 'opacity-100' : 'opacity-0',
        'motion-safe:transition-opacity motion-safe:duration-300',
      )}
    >
      <div
        className={cn('h-full origin-left bg-progress', motion && 'motion-safe:transition-transform', motion)}
        style={{ transform: `scaleX(${progress})` }}
      />
      {/* The glow rides the leading edge: a full-width track translated, not
          scaled, so the glow keeps its shape. */}
      <div
        className={cn('absolute inset-0', motion && 'motion-safe:transition-transform', motion)}
        style={{ transform: `translateX(${(progress - 1) * 100}%)` }}
      >
        <div className="absolute top-0 right-0 h-full w-24 bg-progress shadow-[0_0_10px_var(--color-progress),0_0_5px_var(--color-progress)]" />
      </div>
    </div>
  )
}
