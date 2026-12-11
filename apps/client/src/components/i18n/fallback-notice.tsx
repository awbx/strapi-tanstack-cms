import { Languages } from 'lucide-react'

import { ContentContainer } from '@/components/layout/content-container'
import { isFallback } from '@/lib/i18n/fallback'
import { languageName } from '@/lib/i18n/locales'
import { useLocale } from '@/lib/i18n/queries'

const NOUNS = { page: 'page', article: 'article', event: 'event', tag: 'tag', author: 'profile' } as const

/**
 * Shown above a document served in the default locale because it has no
 * version in the page's language: "This page isn't available in Français
 * yet". Nothing when the document is in the page's language.
 */
export function FallbackNotice({ document, kind }: { document: { locale?: string | null }; kind: keyof typeof NOUNS }) {
  const { locale, config } = useLocale()
  if (!isFallback(document, locale)) return null
  return (
    <div className="border-b bg-muted/60">
      <ContentContainer>
        <p role="status" className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
          <Languages aria-hidden className="size-4 shrink-0 text-primary" />
          <span>
            This {NOUNS[kind]} isn’t available in <span lang={locale}>{languageName(locale, config)}</span> yet. Showing the{' '}
            <span lang={document.locale!}>{languageName(document.locale!, config)}</span> version.
          </span>
        </p>
      </ContentContainer>
    </div>
  )
}

/** The `lang` of a document's content when it differs from the page's (a fallback). */
export function useContentLang(document: { locale?: string | null } | undefined) {
  const { locale } = useLocale()
  return isFallback(document, locale) ? document!.locale! : undefined
}
