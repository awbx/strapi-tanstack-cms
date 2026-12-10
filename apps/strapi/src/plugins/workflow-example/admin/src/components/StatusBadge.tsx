import { Badge } from '@strapi/design-system';
import type { RequestStatus } from '@cms/strapi-schemas/workflow-example';

import { STATUS_LABELS, STATUS_VARIANTS } from '../api';

export const StatusBadge = ({ status }: { status: RequestStatus }) => (
  <Badge variant={STATUS_VARIANTS[status]}>{STATUS_LABELS[status]}</Badge>
);
