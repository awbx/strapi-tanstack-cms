/**
 * Admin side of the audit log: the "Audit log" page in the left menu and the
 * "Recent activity" homepage widget (in "Add widget"), both only for super
 * admins and roles with `plugin::audit-log.read` (Settings > Administration
 * panel > Roles > Plugins > Audit log).
 */
import type { StrapiApp } from '@strapi/strapi/admin';
import { ClockCounterClockwise } from '@strapi/icons';

import { PLUGIN_ID, READ_ACTION } from '../../shared/types';

export default {
  register(app: StrapiApp) {
    app.registerPlugin({ id: PLUGIN_ID, name: 'Audit log' });

    app.addMenuLink({
      to: `plugins/${PLUGIN_ID}`,
      icon: ClockCounterClockwise,
      intlLabel: { id: `${PLUGIN_ID}.menu`, defaultMessage: 'Audit log' },
      permissions: [{ action: READ_ACTION, subject: null } as never],
      Component: () => import('./pages/App'),
    });

    app.widgets.register({
      id: 'recent',
      pluginId: PLUGIN_ID,
      icon: ClockCounterClockwise,
      title: { id: `${PLUGIN_ID}.widget.recent.title`, defaultMessage: 'Recent activity' },
      link: { label: { id: `${PLUGIN_ID}.widget.recent.link`, defaultMessage: 'Open the audit log' }, href: `/plugins/${PLUGIN_ID}` },
      permissions: [{ action: READ_ACTION }],
      component: async () => (await import('./RecentWidget')).RecentWidget,
    });
  },
};
