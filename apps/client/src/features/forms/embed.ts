/**
 * A form embedded in another site: the page in the iframe
 * (`/forms/<slug>/embed`) tells its parent page its height and when it was
 * submitted, with `postMessage`; `/forms/embed.js` (embedScript below) is
 * the parent's side: it injects the iframe and listens, accepting messages
 * only from the site's origin and from its own iframe.
 *
 * Snippets (the admin's Share panel shows them):
 *   <script src="https://site.example/forms/embed.js" data-form="quote-request"></script>
 *   <iframe src="https://site.example/forms/quote-request/embed" title="…" style="width:100%;border:0" height="900"></iframe>
 *
 * Messages carry no answers: `{ source: 'cms-form', type: 'resize', slug,
 * height }` and `{ source: 'cms-form', type: 'submitted', slug }`. The
 * parent page gets a `cms-form:submitted` DOM event on the iframe (it
 * bubbles), `detail: { slug }`.
 */

export const EMBED_MESSAGE_SOURCE = 'cms-form'

export type EmbedMessage =
  | { source: typeof EMBED_MESSAGE_SOURCE; type: 'resize'; slug: string; height: number }
  | { source: typeof EMBED_MESSAGE_SOURCE; type: 'submitted'; slug: string }

/** Whether a page path is a form's embed (framed by any site: `frame-ancestors *`). */
export const isFormEmbedPath = (pathname: string) => /^(\/[a-z]{2,3}(-[A-Za-z0-9]{2,8})?)?\/forms\/[a-z0-9-]+\/embed\/?$/.test(pathname)

/** The frame-ancestors policy of a response: embeds may be framed anywhere, the rest keeps the site's. */
export const framePolicyFor = (pathname: string, sitePolicy: string) => (isFormEmbedPath(pathname) ? 'frame-ancestors *' : sitePolicy)

/** Tells the parent page (none: a no-op). Nothing in it is secret, so any parent may read it. */
export function postToParent(message: EmbedMessage extends infer M ? (M extends EmbedMessage ? Omit<M, 'source'> : never) : never) {
  if (typeof window === 'undefined' || window.parent === window) return
  window.parent.postMessage({ source: EMBED_MESSAGE_SOURCE, ...message }, '*')
}

/**
 * The parent page's script, served as `/forms/embed.js` (vanilla, no
 * dependencies, a few hundred bytes). For each `<script data-form>` of this
 * site not yet handled: an iframe right after it (`data-locale` for a
 * language, `data-token` for an unlisted form's secret, `data-title` for the
 * iframe's accessible name, `data-height` for the height before it loads).
 */
export function embedScript(): string {
  return `/* Form embed: <script src=".../forms/embed.js" data-form="<slug>"></script> */
(function () {
  'use strict';
  var SOURCE = ${JSON.stringify(EMBED_MESSAGE_SOURCE)};
  var current = document.currentScript;
  var origin = new URL(current ? current.src : '/', location.href).origin;
  // One state per site (two sites' embeds may share a page).
  var key = '__cmsForms ' + origin;
  var state = window[key] = window[key] || { frames: [], listening: false };
  var frames = state.frames;
  function mount(script) {
    if (script.getAttribute('data-cms-form-mounted')) return;
    var slug = script.getAttribute('data-form') || '';
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return;
    script.setAttribute('data-cms-form-mounted', '1');
    var locale = script.getAttribute('data-locale');
    var token = script.getAttribute('data-token');
    var src = origin + (locale && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(locale) ? '/' + locale : '') + '/forms/' + slug + '/embed' + (token ? '?token=' + encodeURIComponent(token) : '');
    var frame = document.createElement('iframe');
    frame.src = src;
    frame.title = script.getAttribute('data-title') || slug;
    frame.setAttribute('loading', 'lazy');
    frame.setAttribute('allow', 'camera; geolocation');
    frame.setAttribute('data-cms-form', slug);
    frame.style.cssText = 'display:block;width:100%;border:0;overflow:hidden;color-scheme:normal';
    frame.height = String(parseInt(script.getAttribute('data-height') || '', 10) || 720);
    script.parentNode.insertBefore(frame, script.nextSibling);
    frames.push(frame);
  }
  if (!state.listening) {
    state.listening = true;
    window.addEventListener('message', function (event) {
      if (event.origin !== origin) return;
      var data = event.data;
      if (!data || data.source !== SOURCE) return;
      for (var i = 0; i < frames.length; i++) {
        var frame = frames[i];
        if (frame.contentWindow !== event.source) continue;
        if (data.type === 'resize' && typeof data.height === 'number' && data.height > 0 && data.height < 100000) {
          frame.height = String(Math.ceil(data.height));
        } else if (data.type === 'submitted') {
          frame.dispatchEvent(new CustomEvent('cms-form:submitted', { bubbles: true, detail: { slug: frame.getAttribute('data-cms-form') } }));
        }
      }
    });
  }
  var scripts = document.querySelectorAll('script[data-form]');
  for (var j = 0; j < scripts.length; j++) {
    if (new URL(scripts[j].src || '/', location.href).origin === origin) mount(scripts[j]);
  }
})();
`
}
