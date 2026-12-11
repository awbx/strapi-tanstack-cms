import type { StrapiApp } from '@strapi/strapi/admin';
import {
  defineRichTextComponent,
  registerRichTextComponent,
} from '@notum-cz/strapi-plugin-tiptap-editor/strapi-admin';
import { YOUTUBE_NODE, youtubeVideoId } from '@cms/shared/rich-text';

import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource-variable/fraunces/opsz.css';
import './extensions/acme.css';
import mark from './extensions/acme-mark.svg';
import { NewsletterExport } from './extensions/newsletter-export';
import { SharedSectionUsagePanel } from './extensions/shared-section-usage';
import { DroppedImagesNotice, wordPaste } from './extensions/word-paste';
import { theme } from './theme';

const BRAND = 'Acme';

/*
 * A YouTube video in rich text (presets with `components: { youtube: true }`,
 * config/plugins.ts): stored as a `youtube` node with the URL the editor
 * pasted. The site embeds youtube-nocookie.com/embed/<id> from the id it
 * reads in that URL, never the URL itself.
 */
type YoutubeAttrs = { url: string | null; title: string | null };

const youtube = defineRichTextComponent<YoutubeAttrs>({
  name: YOUTUBE_NODE,
  label: 'YouTube video',
  attributes: {
    url: { default: null, form: { type: 'url', label: 'Video URL', placeholder: 'https://www.youtube.com/watch?v=…', required: true } },
    title: { default: null, form: { type: 'text', label: 'Title (read by screen readers)' } },
  },
  validate: (attrs) => (youtubeVideoId(attrs.url) ? null : { url: 'Enter a YouTube video URL' }),
});

export default {
  config: {
    locales: [],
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
  register(_app: StrapiApp) {
    registerRichTextComponent(youtube);
    // Cleans pastes from Word, LibreOffice and Google Docs (./extensions/word-paste.tsx).
    registerRichTextComponent(wordPaste);
  },
  bootstrap(app: StrapiApp) {
    // The notice for images a Word paste left out.
    app.getPlugin('content-manager').injectComponent('editView', 'right-links', {
      name: 'rich-text-dropped-images',
      Component: DroppedImagesNotice,
    });
    // "Used on N pages" in a shared section's edit view.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (app.getPlugin('content-manager').apis as any).addEditViewSidePanel([SharedSectionUsagePanel]);
    // "Export CSV" on the newsletter subscribers' list.
    app.getPlugin('content-manager').injectComponent('listView', 'actions', {
      name: 'newsletter-export',
      Component: NewsletterExport,
    });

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
