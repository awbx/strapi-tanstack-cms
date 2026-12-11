/**
 * The header of every screen of one form, like the Content Manager's edit
 * view: a back link, the form's name with its status (draft / published /
 * modified / closed, the CM's `Status` colours), the screen's actions on the
 * right, and the form's tabs (Build, Logic, JSON, Settings, Share,
 * Submissions) as Strapi "simple" tabs. The tabs are links: the builder's
 * use `?tab=`, Submissions is its own route.
 *
 * Usage (inside `Page.Main`): pass the screen's body as children; it is
 * rendered in the active tab's panel, inside `Layouts.Content`.
 *
 *   <Page.Main>
 *     <FormHeader form={form} active="submissions" actions={<Button>Export</Button>}>
 *       …the table…
 *     </FormHeader>
 *   </Page.Main>
 *
 * Without children only the header and the tab list are rendered (then
 * render your own `Layouts.Content` after it).
 */
import * as React from 'react';

import { Box, Status, Tabs, Typography } from '@strapi/design-system';
import { BackButton, Layouts, Page, RESPONSIVE_DEFAULT_SPACING } from '@strapi/strapi/admin';
import { useNavigate } from 'react-router-dom';

import { PLUGIN_ID } from '../../../shared/constants';
import type { FormAdmin } from '../api';
import { useT } from '../utils/i18n';

export type FormTab = 'build' | 'logic' | 'json' | 'settings' | 'share' | 'submissions';

export const FORM_TABS: FormTab[] = ['build', 'logic', 'json', 'settings', 'share', 'submissions'];

const HOME = `/plugins/${PLUGIN_ID}`;

/** Where a tab of a form lives. */
export const formTabPath = (id: number | string, tab: FormTab) =>
  tab === 'submissions' ? `${HOME}/forms/${id}/submissions` : tab === 'build' ? `${HOME}/forms/${id}` : `${HOME}/forms/${id}?tab=${tab}`;

export interface FormHeaderProps {
  form: Pick<FormAdmin, 'id' | 'name' | 'formStatus' | 'version' | 'hasChanges'> & { submissionCount?: number | null };
  /** The tab of this screen. */
  active: FormTab;
  /** Buttons on the right (Save, Publish, Export…). */
  actions?: React.ReactNode;
  /** Under the title (the builder's save state). */
  subtitle?: React.ReactNode;
  /** A number after a tab's name (e.g. the JSON tab's errors). */
  counts?: Partial<Record<FormTab, number>>;
  /** The screen's body, rendered in the active tab's panel. */
  children?: React.ReactNode;
}

/** The form's status as the Content Manager shows a document's. */
export function FormStatus({ form }: { form: FormHeaderProps['form'] }) {
  const { t } = useT();
  const modified = form.formStatus === 'published' && form.hasChanges;
  const variant = modified ? 'alternative' : form.formStatus === 'published' ? 'success' : form.formStatus === 'closed' ? 'neutral' : 'secondary';
  const label = modified ? t('status.modified', 'Modified') : t(`status.${form.formStatus}`, form.formStatus);
  return (
    <Status variant={variant} size="S" role="status" aria-label={label}>
      <Typography tag="span" variant="omega" fontWeight="bold">
        {label}
      </Typography>
    </Status>
  );
}

export function FormHeader({ form, active, actions, subtitle, counts, children }: FormHeaderProps) {
  const { t } = useT();
  const navigate = useNavigate();
  const names: Record<FormTab, string> = {
    build: t('tabs.build', 'Build'),
    logic: t('tabs.logic', 'Logic'),
    json: t('tabs.json', 'JSON'),
    settings: t('tabs.settings', 'Settings'),
    share: t('tabs.share', 'Share'),
    submissions: t('tabs.submissions', 'Submissions'),
  };
  const count = (tab: FormTab) => (tab === 'submissions' ? (form.submissionCount ?? undefined) : counts?.[tab]);
  const tabs = (
    <Tabs.Root variant="simple" value={active} onValueChange={(tab: string) => navigate(formTabPath(form.id, tab as FormTab))}>
      <Tabs.List aria-label={t('tabs.label', 'Form sections')}>
        {FORM_TABS.map((tab) => (
          <Tabs.Trigger key={tab} value={tab} data-testid={`form-tab-${tab}`}>
            {names[tab]}
            {count(tab) ? ` (${count(tab)})` : ''}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {children === undefined ? (
        <Tabs.Content value={active} />
      ) : (
        <Box paddingTop={6}>
          <Tabs.Content value={active}>{children}</Tabs.Content>
        </Box>
      )}
    </Tabs.Root>
  );
  return (
    <>
      <Page.Title>{form.name}</Page.Title>
      <Layouts.Header
        navigationAction={<BackButton fallback={HOME} />}
        title={form.name}
        secondaryAction={<FormStatus form={form} />}
        subtitle={subtitle}
        primaryAction={actions}
      />
      {children === undefined ? (
        <Box paddingLeft={RESPONSIVE_DEFAULT_SPACING} paddingRight={RESPONSIVE_DEFAULT_SPACING}>
          {tabs}
        </Box>
      ) : (
        <Layouts.Content>{tabs}</Layouts.Content>
      )}
    </>
  );
}
