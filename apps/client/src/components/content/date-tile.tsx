import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'
import { intlLocale } from '@/lib/i18n/translate'

/*
 * Same fixed locale and time zone as `lib/utils/date`: the server and the
 * browser must print the same thing (hydration).
 */
const LOCALE = 'en-US'
const TIME_ZONE = 'UTC'

/** `locale`: the page's language (`t.locale`). */
function part(value: string, options: Intl.DateTimeFormatOptions, locale = LOCALE) {
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: TIME_ZONE, ...options }).format(new Date(value))
}

/** "9:00 AM UTC" */
export function formatTime(value: string, locale?: string) {
  return `${part(value, { timeStyle: 'short' }, locale)} ${TIME_ZONE}`
}

/** "Mon, Jun 15" */
export function formatDay(value: string, locale?: string) {
  return part(value, { weekday: 'short', month: 'short', day: 'numeric' }, locale)
}

/** True when both dates fall on the same calendar day (UTC). */
export function sameDay(a: string, b: string) {
  return part(a, { dateStyle: 'short' }) === part(b, { dateStyle: 'short' })
}

/*
 * An event's date, read first: the month in small caps, the day large in the
 * display face. `muted` for past events.
 */
export function DateTile({
  date,
  size = 'md',
  muted,
  className,
}: {
  date: string
  size?: 'md' | 'lg'
  muted?: boolean
  className?: string
}) {
  const { locale } = useT()
  return (
    <time
      dateTime={date}
      className={cn(
        'flex shrink-0 flex-col items-center justify-center rounded-xl border bg-card text-center',
        size === 'lg' ? 'size-24 sm:size-28' : 'size-20',
        className,
      )}
    >
      <span className="text-sm font-semibold tracking-wide text-muted-foreground [font-variant-caps:all-small-caps]">
        {part(date, { month: 'short' }, locale)}
      </span>
      <span
        className={cn(
          'font-display leading-none font-semibold tracking-tight',
          size === 'lg' ? 'text-5xl sm:text-6xl' : 'text-4xl',
          muted ? 'text-muted-foreground' : 'text-primary',
        )}
      >
        {part(date, { day: 'numeric' }, locale)}
      </span>
      <span className="mt-0.5 text-xs text-muted-foreground">{part(date, { year: 'numeric' }, locale)}</span>
    </time>
  )
}
