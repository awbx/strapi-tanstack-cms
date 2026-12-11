import { useLocation } from '@tanstack/react-router'

import { previewExitHref } from '@/lib/preview/preview'
import { usePreview } from '@/lib/preview/queries'
import { useT } from '@/lib/i18n/use-t'

/*
 * Shown on every page while the browser is in preview mode, so an editor
 * never mistakes a draft for the live site. Exiting is a full page load: the
 * server clears the httpOnly cookie and renders the public page again.
 */
export function PreviewBanner() {
  const preview = usePreview()
  const href = useLocation({ select: (location) => location.href })
  const t = useT()
  if (!preview) return null

  return (
    <div role="status" className="sticky top-0 z-50 bg-amber-400 text-amber-950 text-sm">
      <div className="container mx-auto flex items-center justify-between gap-4 px-4 py-2">
        <span>
          <strong>{t('preview.mode')}</strong> · {preview.status === 'draft' ? t('preview.draft') : t('preview.published')}
          {preview.locale ? ` · ${preview.locale}` : ''}
        </span>
        <a href={previewExitHref(href)} className="font-medium underline underline-offset-2 hover:no-underline">
          {t('preview.exit')}
        </a>
      </div>
    </div>
  )
}
