import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

import { formatDate, statusLabel, STATUS_TONES } from '../status'
import type { RequestStatus } from '@cms/strapi-schemas/workflow-example'
import { useT } from '@/lib/i18n/use-t'

export function StatusBadge({ status, className, ...props }: { status: RequestStatus; className?: string; 'data-testid'?: string }) {
  const t = useT()
  return (
    <Badge variant="outline" className={cn('font-semibold whitespace-nowrap', STATUS_TONES[status], className)} data-status={status} {...props}>
      {statusLabel(t, status)}
    </Badge>
  )
}

/** A date or time rendered on the server and again in the browser's time zone. */
export function DateTime({ value, withTime = true }: { value: string; withTime?: boolean }) {
  const t = useT()
  return (
    <time dateTime={value} suppressHydrationWarning>
      {formatDate(value, withTime, t.locale)}
    </time>
  )
}
