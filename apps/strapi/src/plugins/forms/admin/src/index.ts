/**
 * Admin side of the form builder: the "Forms" page in the left menu with
 * the forms list, the visual builder (palette, canvas, properties, live
 * preview, JSON tab, publish), the settings and Share panel, and the
 * submissions table with its detail drawer, exports and statistics.
 * Texts in English and French (translations/*.json, the admin's language).
 *
 * Shown to super admins and roles with "Manage forms" or "Read submissions"
 * (Settings > Administration panel > Roles > Plugins > Forms).
 */
import type { StrapiApp } from '@strapi/strapi/admin';
import { Feather } from '@strapi/icons';

import { ACTIONS, PLUGIN_ID } from '../../shared/constants';
import { dictionaries } from './utils/i18n';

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

  /** The plugin's texts for the admin's own translations (the menu label). */
  async registerTrads({ locales }: { locales: string[] }) {
    return locales.map((locale) => {
      const dictionary = dictionaries[locale] ?? {};
      return { locale, data: Object.fromEntries(Object.entries(dictionary).map(([key, value]) => [`${PLUGIN_ID}.${key}`, value])) };
    });
  },
};
