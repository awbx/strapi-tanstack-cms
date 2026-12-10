import type { StrapiApp } from '@strapi/strapi/admin';

import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource-variable/fraunces/opsz.css';
import './extensions/acme.css';
import mark from './extensions/acme-mark.svg';
import { theme } from './theme';

const BRAND = 'Acme';

export default {
  config: {
    auth: { logo: mark },
    menu: { logo: mark },
    theme,
    // Product strings that name Strapi where the brand belongs. Version numbers,
    // Strapi Cloud and support links keep their name.
    translations: {
      en: {
        'Auth.form.welcome.title': `Welcome to ${BRAND}`,
        'Auth.form.welcome.subtitle': `Log in to your ${BRAND} account`,
        'Auth.form.register.subtitle': `Credentials are only used to authenticate in ${BRAND}. All saved data will be stored in your database.`,
        'app.components.LeftMenu.navbrand.title': `${BRAND} Dashboard`,
        'Settings.permissions.users.listview.header.subtitle': `All the users who have access to the ${BRAND} admin panel`,
      },
    },
    tutorials: false,
    notifications: { releases: false },
  },
  bootstrap(_app: StrapiApp) {
    // `tutorials: false` no longer reaches Strapi 5's guided tour, which keeps
    // its state per browser. Start it switched off; the profile page can
    // still restart it.
    if (localStorage.getItem('STRAPI_GUIDED_TOUR') === null) {
      localStorage.setItem('STRAPI_GUIDED_TOUR', JSON.stringify({ enabled: false }));
    }

    // Strapi 5 has no favicon or document-title setting: the admin's HTML
    // carries no icon link (browsers fall back to /favicon.ico) and pages set
    // `<page> | Strapi` as the title.
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.type = 'image/svg+xml';
    icon.href = mark;
    document.head.appendChild(icon);

    const brandTitle = () => {
      const title = document.title.replace(/^Strapi Admin$/, `${BRAND} Admin`).replace(/\| Strapi$/, `| ${BRAND}`);
      if (title !== document.title) document.title = title;
    };
    brandTitle();
    new MutationObserver(brandTitle).observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  },
};
