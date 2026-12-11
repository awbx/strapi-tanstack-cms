/**
 * The Share panel: the form's public URLs per locale, and the embed
 * snippets. The formats are the contract of packages/forms/SPEC.md
 * "Embedding" (§16), which the site serves.
 */

export interface ShareInput {
  /** The site's origin (CLIENT_URL), without a trailing slash. */
  siteUrl: string;
  slug: string;
  locales: string[];
  defaultLocale: string;
  access: 'public' | 'signed-in' | 'unlisted';
  accessToken?: string | null;
}

const withToken = (url: string, input: ShareInput) => (input.access === 'unlisted' && input.accessToken ? `${url}?token=${encodeURIComponent(input.accessToken)}` : url);

/** `/forms/<slug>` in the default locale, `/<locale>/forms/<slug>` in the others (like every page of the site). */
export function formPath(slug: string, locale: string, defaultLocale: string): string {
  return locale === defaultLocale ? `/forms/${slug}` : `/${locale}/forms/${slug}`;
}

export function publicUrls(input: ShareInput): Array<{ locale: string; url: string }> {
  return input.locales.map((locale) => ({ locale, url: withToken(`${input.siteUrl}${formPath(input.slug, locale, input.defaultLocale)}`, input) }));
}

export function embedUrl(input: ShareInput, locale: string): string {
  return withToken(`${input.siteUrl}${formPath(input.slug, locale, input.defaultLocale)}/embed`, input);
}

const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** `<iframe src="<site>/forms/<slug>/embed">`, sized by the page that embeds it (the script snippet resizes it itself). */
export function iframeSnippet(input: ShareInput, locale: string, title: string): string {
  return `<iframe src="${attribute(embedUrl(input, locale))}" title="${attribute(title)}" width="100%" height="800" style="border:0;max-width:100%" loading="lazy"></iframe>`;
}

/** `<script src="<site>/forms/embed.js" data-form="<slug>">`: inserts the iframe where it stands and keeps it at the form's height. */
export function scriptSnippet(input: ShareInput, locale: string): string {
  const extra = [
    locale !== input.defaultLocale ? ` data-locale="${attribute(locale)}"` : '',
    input.access === 'unlisted' && input.accessToken ? ` data-token="${attribute(input.accessToken)}"` : '',
  ].join('');
  return `<script src="${attribute(input.siteUrl)}/forms/embed.js" data-form="${attribute(input.slug)}"${extra} async></script>`;
}
