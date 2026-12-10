import type { StrapiApp } from '@strapi/strapi/admin';
import {
  defineRichTextComponent,
  registerRichTextComponent,
} from '@notum-cz/strapi-plugin-tiptap-editor/strapi-admin';
import { YOUTUBE_NODE, youtubeVideoId } from '@cms/shared/rich-text';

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
  },
  register(_app: StrapiApp) {
    registerRichTextComponent(youtube);
  },
  bootstrap(_app: StrapiApp) {},
};
