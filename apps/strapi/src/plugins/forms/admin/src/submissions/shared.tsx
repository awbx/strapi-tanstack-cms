/**
 * What the submissions table and the submission page share: the form and
 * its assignees (cached between the two), the user's permissions, the
 * status badge and the URLs.
 */
import * as React from 'react';

import { Status, Typography } from '@strapi/design-system';
import { useAuth } from '@strapi/strapi/admin';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { API, type Assignee, type FormAdmin } from '../api';
import { translator, useT, type Translate } from '../utils/i18n';
import { useRequest } from './useRequest';

export const HOME = `/plugins/${PLUGIN_ID}`;
export const listPath = (formId: string) => `${HOME}/forms/${formId}/submissions`;
/** The list route's URL prefix: every cached list of a form (invalidated together). */
export const listApi = (formId: string) => `${API}/forms/${formId}/submissions?`;
export const detailApi = (submissionId: string) => `${API}/submissions/${submissionId}`;

/** `t` that keeps its identity between renders (memoized lists and headers). */
export function useStableT(): Translate {
  const { locale } = useT();
  return React.useMemo(() => translator(locale), [locale]);
}

export interface Can {
  read: boolean;
  update: boolean;
  export: boolean;
  delete: boolean;
}

const NO_PERMISSIONS: Array<{ action: string }> = [];

/**
 * The user's rights on submissions (buttons are shown accordingly; the
 * server checks again), read from the user's permissions by action.
 * useRBAC names its answers after the action's last segment: the
 * submissions' `manage` ("Change status, notes, assignee") came back as
 * `canManage`, never `canUpdate`, and `forms.manage` would answer for it.
 */
export function useCan(): Can {
  const permissions = useAuth('FormsSubmissions', (state) => state.permissions) ?? NO_PERMISSIONS;
  return React.useMemo(() => {
    const has = (action: string) => permissions.some((permission) => permission.action === action);
    return { read: has(ACTIONS.read), update: has(ACTIONS.update), export: has(ACTIONS.export), delete: has(ACTIONS.delete) };
  }, [permissions]);
}

/** The form (title, slug, locales, definition) and who submissions may be assigned to. */
export function useForm(formId: string) {
  const form = useRequest<{ data: FormAdmin }>(`${API}/forms/${formId}`, { fresh: 60_000 });
  const assignees = useRequest<{ data: Assignee[] }>(`${API}/forms/${formId}/assignees`, { fresh: 300_000 });
  return { form: form.data?.data, failed: Boolean(form.error), assignees: assignees.data?.data ?? EMPTY };
}

const EMPTY: Assignee[] = [];

const VARIANT: Record<string, 'primary' | 'secondary' | 'neutral' | 'danger' | 'warning' | 'alternative' | 'success'> = {
  new: 'primary',
  read: 'neutral',
  // `alternative` fails the contrast check in the site's admin theme.
  archived: 'secondary',
  spam: 'danger',
  pending_payment: 'warning',
};

/** A submission's status as Strapi shows a document's (Draft, Published). */
export const StatusBadge = React.memo(function StatusBadge({ status, size = 'S' }: { status: string; size?: 'S' | 'M' }) {
  const { t } = useT();
  const label = t(`submission.${status}`, status);
  return (
    <Status variant={VARIANT[status] ?? 'neutral'} size={size} width="min-content">
      <Typography tag="span" variant={size === 'S' ? 'omega' : 'pi'} fontWeight="bold">
        {label}
      </Typography>
    </Status>
  );
});
