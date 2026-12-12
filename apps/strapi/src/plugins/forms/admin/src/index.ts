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
import { ListPlus } from '@strapi/icons';

import { ACTIONS, PLUGIN_ID } from '../../shared/constants';

/**
 * The plugin's texts, loaded when the admin asks for them: not in the
 * admin's main bundle (the pages read them through utils/i18n, in their own
 * lazy chunks).
 */
const DICTIONARIES: Record<string, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('./translations/en.json'),
  fr: () => import('./translations/fr.json'),
};

export default {
  register(app: StrapiApp) {
    app.registerPlugin({ id: PLUGIN_ID, name: 'Forms' });

    app.addMenuLink({
      to: `plugins/${PLUGIN_ID}`,
      icon: ListPlus,
      intlLabel: { id: `${PLUGIN_ID}.menu`, defaultMessage: 'Forms' },
      permissions: [{ action: ACTIONS.manage, subject: null } as never, { action: ACTIONS.read, subject: null } as never],
      Component: () => import('./pages/App'),
    });
  },

  /** The plugin's texts for the admin's own translations (the menu label). */
  async registerTrads({ locales }: { locales: string[] }) {
    return Promise.all(
      locales.map(async (locale) => {
        try {
          const dictionary = DICTIONARIES[locale] ? (await DICTIONARIES[locale]()).default : {};
          return { locale, data: Object.fromEntries(Object.entries(dictionary).map(([key, value]) => [`${PLUGIN_ID}.${key}`, value])) };
        } catch {
          return { locale, data: {} };
        }
      }),
    );
  },
};
