/**
 * Admin side of the example workflow: a "Requests" page in the left menu and a
 * homepage widget, both shown only to roles with `plugin::workflow-example.read`
 * (Settings > Administration panel > Roles > Plugins > Workflow example).
 * The plugin is only bundled when WORKFLOW_EXAMPLE_FEATURES.enabled at
 * `strapi build` time (config/plugins.ts).
 */
import type { StrapiApp } from '@strapi/strapi/admin';
import { BulletList } from '@strapi/icons';

import { PLUGIN_ID, READ } from './constants';

export default {
  register(app: StrapiApp) {
    app.registerPlugin({ id: PLUGIN_ID, name: 'Workflow example' });

    app.addMenuLink({
      to: `plugins/${PLUGIN_ID}`,
      icon: BulletList,
      intlLabel: { id: `${PLUGIN_ID}.menu`, defaultMessage: 'Requests' },
      permissions: [{ action: READ, subject: null } as never],
      Component: () => import('./pages/App'),
    });

    app.widgets.register({
      id: 'requests',
      pluginId: PLUGIN_ID,
      icon: BulletList,
      title: { id: `${PLUGIN_ID}.widget.title`, defaultMessage: 'Requests' },
      link: { label: { id: `${PLUGIN_ID}.widget.link`, defaultMessage: 'Open requests' }, href: `/plugins/${PLUGIN_ID}` },
      permissions: [{ action: READ }],
      component: async () => (await import('./components/RequestsWidget')).RequestsWidget,
    });
  },
};
