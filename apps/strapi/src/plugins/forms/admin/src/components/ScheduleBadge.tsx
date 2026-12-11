/**
 * A form's next scheduled change as a small badge ("Publishes 20 Dec 2026,
 * 09:00 CET"), for the forms list and the form header. Renders nothing
 * without a schedule.
 *
 *   <ScheduleBadge nextSchedule={form.nextSchedule} />
 */
import { Badge, Flex } from '@strapi/design-system';
import { Clock } from '@strapi/icons';

import type { NextSchedule, ScheduleAction } from '../api';
import { formatScheduleTime } from '../lib/schedule';
import { useT, type Translate } from '../utils/i18n';

export const scheduleActionText = (t: Translate, action: ScheduleAction, when: string) =>
  action === 'close'
    ? t('schedule.closes', 'Closes {when}', { when })
    : action === 'open'
      ? t('schedule.opens', 'Reopens {when}', { when })
      : t('schedule.publishes', 'Publishes {when}', { when });

export function ScheduleBadge({ nextSchedule }: { nextSchedule?: NextSchedule | null }) {
  const { t, locale } = useT();
  if (!nextSchedule || typeof nextSchedule.publishAt !== 'string') return null;
  const text = scheduleActionText(t, nextSchedule.action, formatScheduleTime(nextSchedule.publishAt, locale));
  return (
    <Badge variant="secondary" data-testid="schedule-badge" title={text}>
      <Flex gap={1} tag="span">
        <Clock aria-hidden width="1.2rem" height="1.2rem" />
        <span>{text}</span>
      </Flex>
    </Badge>
  );
}
