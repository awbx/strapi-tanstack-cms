import { Languages } from 'lucide-react'

import { ContentContainer } from '@/components/layout/content-container'
import { isFallback } from '@/lib/i18n/fallback'
import { languageName } from '@/lib/i18n/locales'
import { useLocale } from '@/lib/i18n/queries'
import { Trans } from '@/lib/i18n/use-t'

const NOTICES = {
  page: 'language.fallback.page',
  article: 'language.fallback.article',
  event: 'language.fallback.event',
  tag: 'language.fallback.tag',
  author: 'language.fallback.author',
} as const

/**
 * Shown above a document served in the default locale because it has no
 * version in the page's language: "This page isn't available in Français
 * yet". Nothing when the document is in the page's language.
 */
export function FallbackNotice({ document, kind }: { document: { locale?: string | null }; kind: keyof typeof NOTICES }) {
  const { locale, config } = useLocale()
  if (!isFallback(document, locale)) return null
  return (
    <div className="border-b bg-muted/60">
      <ContentContainer>
        <p role="status" className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
          <Languages aria-hidden className="size-4 shrink-0 text-primary" />
          <span>
            <Trans
              k={NOTICES[kind]}
              values={{
                language: <span lang={locale}>{languageName(locale, config)}</span>,
                fallback: <span lang={document.locale!}>{languageName(document.locale!, config)}</span>,
              }}
            />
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
