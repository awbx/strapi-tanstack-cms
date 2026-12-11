/**
 * Admin side of the form builder (minimal, phase 1): the "Forms" page in the
 * left menu: the forms list, a JSON editor of a form's settings and
 * definition with the server's validation errors, publish, and a basic
 * submissions list with the detail, status changes and the exports. The
 * visual builder and the full submissions table replace it (phase 2) on the
 * same admin routes (README "Forms").
 *
 * Shown to super admins and roles with "Manage forms" or "Read submissions"
 * (Settings > Administration panel > Roles > Plugins > Forms).
 */
import type { StrapiApp } from '@strapi/strapi/admin';
import { Feather } from '@strapi/icons';

import { ACTIONS, PLUGIN_ID } from '../../shared/constants';

export default {
  register(app: StrapiApp) {
    app.registerPlugin({ id: PLUGIN_ID, name: 'Forms' });

    app.addMenuLink({
      to: `plugins/${PLUGIN_ID}`,
      icon: Feather,
      intlLabel: { id: `${PLUGIN_ID}.menu`, defaultMessage: 'Forms' },
      permissions: [{ action: ACTIONS.manage, subject: null } as never, { action: ACTIONS.read, subject: null } as never],
      Component: () => import('./pages/App'),
    });
  },
};
