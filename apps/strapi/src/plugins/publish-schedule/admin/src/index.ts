/**
 * Admin side of scheduled publishing: the "Scheduling" panel in the edit view
 * and the "Scheduled" homepage widget (in "Add widget").
 */
import type { StrapiApp } from '@strapi/strapi/admin';
import { Clock } from '@strapi/icons';

import { PLUGIN_ID } from '../../shared/types';
import { SchedulePanel } from './SchedulePanel';

export default {
  register(app: StrapiApp) {
    app.registerPlugin({ id: PLUGIN_ID, name: 'Scheduled publishing' });

    app.widgets.register({
      id: 'upcoming',
      pluginId: PLUGIN_ID,
      icon: Clock,
      title: { id: `${PLUGIN_ID}.widget.upcoming.title`, defaultMessage: 'Scheduled (next 7 days)' },
      permissions: [{ action: 'plugin::content-manager.explorer.read' }],
      component: async () => (await import('./UpcomingWidget')).UpcomingWidget,
    });
  },

  bootstrap(app: StrapiApp) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (app.getPlugin('content-manager').apis as any).addEditViewSidePanel([SchedulePanel]);
  },
};
