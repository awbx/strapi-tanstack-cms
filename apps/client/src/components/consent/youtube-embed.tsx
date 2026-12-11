/**
 * A YouTube video behind marketing consent: even youtube-nocookie.com stores
 * identifiers once the player loads, so until marketing is allowed a
 * placeholder stands in. "Load video" loads this one video only (the visitor
 * asked for it); allowing marketing in the cookie settings loads them all.
 */
import * as React from 'react'
import { Play } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ConsentGate, useConsent } from '@/lib/consent/context'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'

export interface YouTubeEmbedProps {
  id: string
  title?: string
  className?: string
}

function Player({ id, title }: { id: string; title?: string }) {
  const t = useT()
  return (
    <iframe
      src={`https://www.youtube-nocookie.com/embed/${id}`}
      title={title ?? t('consent.videoTitle')}
      className="size-full"
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowFullScreen
    />
  )
}

function Placeholder({ title, onLoad }: { title?: string; onLoad: () => void }) {
  const { settings, openSettings } = useConsent()
  return (
    <div data-testid="video-placeholder" className="flex size-full flex-col items-center justify-center gap-4 p-6 text-center">
      {title && <p className="font-display text-lg font-semibold text-foreground">{title}</p>}
      <p className="max-w-md text-sm text-muted-foreground">{settings.videoNotice}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={onLoad}>
          <Play aria-hidden />
          {settings.loadVideoLabel}
        </Button>
        <Button variant="ghost" onClick={openSettings}>
          {settings.settingsLinkLabel}
        </Button>
      </div>
    </div>
  )
}

export function YouTubeEmbed({ id, title, className }: YouTubeEmbedProps) {
  const [loadedOnce, setLoadedOnce] = React.useState(false)
  return (
    <div className={cn('aspect-video w-full overflow-hidden rounded-2xl bg-muted', className)}>
      {loadedOnce ? (
        <Player id={id} title={title} />
      ) : (
        <ConsentGate category="marketing" fallback={<Placeholder title={title} onLoad={() => setLoadedOnce(true)} />}>
          <Player id={id} title={title} />
        </ConsentGate>
      )}
    </div>
  )
}
