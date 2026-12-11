import { AUTH_FEATURES } from '@cms/shared'
import { createFileRoute, Outlet } from '@tanstack/react-router'

import { requireFeature } from '@/lib/auth/features'
import { useT } from '@/lib/i18n/use-t'
import { Trans } from '@/lib/i18n/use-t'

/* Every /auth page: not found while end-user auth is off (FEATURES.auth.enabled). */
export const Route = createFileRoute('/auth')({
  beforeLoad: () => requireFeature(AUTH_FEATURES.enabled),
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  component: AuthLayout,
})

/* Split screen on large screens: the form on the left, Acme's brand panel on the right. */
function AuthLayout() {
  return (
    <section className="mx-auto grid w-full max-w-7xl gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:min-h-[calc(100svh-4rem)] lg:grid-cols-2 lg:gap-16 lg:px-8 lg:py-10">
      {/* Top-aligned, not centred: switching sign-in method must not make the heading jump. */}
      <div className="flex justify-center lg:py-16 xl:py-20">
        <div className="w-full max-w-md">
          <Outlet />
        </div>
      </div>
      <BrandPanel />
    </section>
  )
}

function BrandPanel() {
  const t = useT()
  return (
    <aside
      aria-hidden
      className="bg-secondary text-secondary-foreground relative isolate hidden overflow-hidden rounded-2xl p-12 lg:flex lg:flex-col lg:justify-between xl:p-14"
    >
      {/* A fine dot grid in the panel's own ink, fading out toward the bottom. */}
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(currentColor_1px,transparent_1.2px)] [mask-image:linear-gradient(to_top,black,transparent_80%)] bg-[size:22px_22px] opacity-[0.12]" />
      {/* The vermilion sun, half set behind the panel's corner, with two rings around it. */}
      <div className="bg-primary absolute -top-20 -right-20 -z-10 size-72 rounded-full" />
      <div className="border-primary/40 absolute -top-40 -right-40 -z-10 size-[28rem] rounded-full border" />
      <div className="border-secondary-foreground/10 absolute -top-60 -right-60 -z-10 size-[38rem] rounded-full border" />

      <p className="flex items-center gap-3 text-sm font-semibold tracking-[0.2em] uppercase">
        <span className="bg-primary size-2.5 rounded-full" />
        {/* i18n-ignore: the placeholder brand name */}
        Acme
      </p>

      <div className="max-w-md space-y-6">
        <p className="font-display text-5xl leading-[1.02] font-medium tracking-tight text-balance xl:text-6xl">
          <Trans k="auth.brandTagline" values={{ highlight: <span className="text-primary">{t('auth.brandHighlight')}</span> }} />
        </p>
        <p className="text-secondary-foreground/75 max-w-sm text-pretty">
          {t('auth.brandText')}
        </p>
      </div>
    </aside>
  )
}
