/**
 * The language switch (navbar and mobile menu): the page's language, and the
 * same page in each of the others. Hidden when Strapi has one locale, and on
 * the pages that are not localized (auth, account).
 */
import { Link, useRouterState } from '@tanstack/react-router'
import { Check, ChevronDown, Globe } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { languageName, switchTarget } from '@/lib/i18n/locales'
import { useLocale, writeLocaleCookie } from '@/lib/i18n/queries'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'

const LOCALIZED_ROUTES = '/{-$locale}'

interface SwitchOption {
  code: string
  name: string
  href: string
  current: boolean
}

/** The switch's options, or null when there is nothing to switch. */
export function useLanguageOptions(): SwitchOption[] | null {
  const { locale, config } = useLocale()
  const state = useRouterState({
    select: (s) => {
      const leaf = s.matches[s.matches.length - 1]
      return {
        href: s.location.href,
        localized: s.matches.some((m) => m.routeId.startsWith(LOCALIZED_ROUTES)) || s.location.pathname === '/',
        // A document's language versions (detail routes' loaders).
        alternates: (leaf?.loaderData as { alternates?: Record<string, string> } | undefined)?.alternates ?? null,
      }
    },
    structuralSharing: true,
  })
  if (config.locales.length < 2 || !state.localized) return null
  return config.locales.map(({ code }) => ({
    code,
    name: languageName(code, config),
    href: switchTarget(code, { href: state.href, alternates: state.alternates }, config),
    current: code === locale,
  }))
}

export function LanguageSwitch({
  className,
  align = 'end',
  onNavigate,
}: {
  className?: string
  align?: 'start' | 'end'
  /** After a language is chosen (the mobile menu closes). */
  onNavigate?: () => void
}) {
  const options = useLanguageOptions()
  const t = useT()
  if (!options) return null
  const current = options.find((o) => o.current)

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn('gap-1.5 rounded-full px-3 font-semibold', className)} aria-label={t('language.current', { name: current?.name ?? '' })}>
          <Globe aria-hidden className="size-4" />
          <span lang={current?.code}>{current?.name}</span>
          <ChevronDown aria-hidden className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-44">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t('language.label')}</DropdownMenuLabel>
        {options.map((option) => (
          <DropdownMenuItem key={option.code} asChild className="cursor-pointer justify-between gap-6">
            <Link
              to={option.href}
              hrefLang={option.code}
              lang={option.code}
              aria-current={option.current ? 'true' : undefined}
              // Remembered for the next visit to `/` (the server redirects to that language's home).
              onClick={() => {
                writeLocaleCookie(option.code)
                onNavigate?.()
              }}
            >
              {option.name}
              {option.current && <Check aria-hidden className="size-4 text-primary" />}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
