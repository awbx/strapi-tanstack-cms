/**
 * "Skip to content" (WCAG 2.4.1, bypass blocks): the first stop of the Tab
 * key, hidden until it has focus, then a visible pill over the header. It
 * moves focus to the page's <main> (MAIN_CONTENT_ID, tabIndex -1), so the next
 * Tab continues from the content instead of the menus.
 */
import type * as React from 'react'

import { cn } from '@/lib/utils'
import { getTranslator } from '@/lib/i18n/translate'

export const MAIN_CONTENT_ID = 'main-content'

/** The link's text in the page's language (lib/i18n catalogs); English for a language without one. */
export function skipLinkLabel(locale: string | undefined): string {
  return getTranslator(locale ?? 'en')('layout.skipToContent')
}

/** Focuses the main landmark (and scrolls to it); false when the page has none. */
export function focusMainContent(doc: Document = document): boolean {
  const main = doc.getElementById(MAIN_CONTENT_ID)
  if (!main) return false
  if (!main.hasAttribute('tabindex')) main.tabIndex = -1
  main.focus({ preventScroll: true })
  main.scrollIntoView({ block: 'start' })
  return true
}

export function SkipLink({ locale, className }: { locale?: string; className?: string }) {
  const onClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    // Focus without a #main-content in the URL (the router owns the URL); the
    // plain href still works before hydration.
    if (focusMainContent()) event.preventDefault()
  }
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={onClick}
      className={cn(
        'sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:rounded-full focus:bg-secondary focus:px-5 focus:py-3',
        'focus:text-sm focus:font-semibold focus:text-secondary-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background',
        className,
      )}
    >
      {skipLinkLabel(locale)}
    </a>
  )
}
