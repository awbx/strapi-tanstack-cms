/**
 * A form embedded in another site (packages/forms/SPEC.md §16): the page in
 * the iframe (`/forms/<slug>/embed`) tells its parent page its height, its
 * steps and when it was sent, with `postMessage`; `/forms/embed.js`
 * (embedScript below) is the parent's side: it injects the iframe and
 * listens, accepting messages only from the site's origin and from its own
 * iframe.
 *
 * Snippets (the admin's Share panel writes them):
 *   <script src="https://site.example/forms/embed.js" data-form="quote-request" async></script>
 *   <iframe src="https://site.example/forms/quote-request/embed" title="…" width="100%" height="800" style="border:0;max-width:100%" loading="lazy"></iframe>
 *
 * Messages carry no answers: `{ type: 'cms-form:height', slug, height,
 * title }`, `{ type: 'cms-form:step', slug, step }` and
 * `{ type: 'cms-form:submitted', slug, id }`. The host page gets a
 * `cms-form:submitted` CustomEvent (`detail: { slug, id }`) on the script
 * element and on `window` (once each).
 */

export type EmbedMessage =
  | { type: 'cms-form:height'; slug: string; height: number; title?: string }
  | { type: 'cms-form:step'; slug: string; step: number }
  | { type: 'cms-form:submitted'; slug: string; id: string }

/** Whether a page path is a form's embed (framed by any site: `frame-ancestors *`). */
export const isFormEmbedPath = (pathname: string) => /^(\/[a-z]{2,3}(-[A-Za-z0-9]{2,8})?)?\/forms\/[a-z0-9-]+\/embed\/?$/.test(pathname)

/** The frame-ancestors policy of a response: embeds may be framed anywhere, the rest keeps the site's. */
export const framePolicyFor = (pathname: string, sitePolicy: string) => (isFormEmbedPath(pathname) ? 'frame-ancestors *' : sitePolicy)

/** Tells the parent page (none: a no-op). Nothing in it is secret, so any parent may read it. */
export function postToParent(message: EmbedMessage) {
  if (typeof window === 'undefined' || window.parent === window) return
  window.parent.postMessage(message, '*')
}

/**
 * The page the embed's answers come from (`sourcePage`): the embedding page
 * (`?source=`, set by embed.js; else the referrer), as origin + path, else
 * the embed's own path.
 */
export function embedSourcePage(search: string, referrer: string, ownPath: string): string {
  for (const candidate of [new URLSearchParams(search).get('source'), referrer]) {
    if (!candidate) continue
    try {
      const url = new URL(candidate)
      if (url.protocol === 'http:' || url.protocol === 'https:') return `${url.origin}${url.pathname}`.slice(0, 300)
    } catch {
      // not a URL: the next one
    }
  }
  return ownPath
}

/**
 * The parent page's script, served as `/forms/embed.js` (vanilla, no
 * dependencies). For each `<script data-form>` of this site not yet
 * handled: an iframe right after it, or in `data-target` (a CSS selector);
 * `data-locale` for a language, `data-token` for an unlisted form's secret.
 */
export function embedScript(): string {
  return `/* Form embed (SPEC.md §16): <script src=".../forms/embed.js" data-form="<slug>" async></script> */
(function () {
  'use strict';
  var SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  var LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
  var current = document.currentScript;
  if (!current) {
    // Loaded async: the last snippet not yet handled.
    var pending = document.querySelectorAll('script[data-form]:not([data-cms-form-mounted])');
    current = pending[pending.length - 1];
  }
  if (!current || !current.src) return;
  var origin = new URL(current.src, location.href).origin;
  // One state per site (two sites' embeds may share a page).
  var key = '__cmsForms ' + origin;
  var state = window[key] = window[key] || { frames: [], listening: false };

  function mount(script) {
    if (script.getAttribute('data-cms-form-mounted')) return;
    var slug = script.getAttribute('data-form') || '';
    if (!SLUG.test(slug)) return;
    script.setAttribute('data-cms-form-mounted', '1');
    var locale = script.getAttribute('data-locale');
    var token = script.getAttribute('data-token');
    var query = [];
    if (token) query.push('token=' + encodeURIComponent(token));
    query.push('source=' + encodeURIComponent(location.origin + location.pathname));
    var frame = document.createElement('iframe');
    frame.src = origin + (locale && LOCALE.test(locale) ? '/' + locale : '') + '/forms/' + slug + '/embed?' + query.join('&');
    frame.title = 'Form';
    frame.width = '100%';
    frame.height = '600';
    frame.setAttribute('loading', 'lazy');
    frame.setAttribute('allow', 'camera; geolocation');
    frame.setAttribute('data-cms-form', slug);
    frame.style.cssText = 'border:0;width:100%';
    var target = script.getAttribute('data-target');
    var container = target ? document.querySelector(target) : null;
    if (container) container.appendChild(frame);
    else script.parentNode.insertBefore(frame, script.nextSibling);
    state.frames.push({ frame: frame, script: script });
  }

  if (!state.listening) {
    state.listening = true;
    window.addEventListener('message', function (event) {
      if (event.origin !== origin) return;
      var data = event.data;
      if (!data || typeof data.type !== 'string' || data.type.indexOf('cms-form:') !== 0) return;
      for (var i = 0; i < state.frames.length; i++) {
        var entry = state.frames[i];
        var frame = entry.frame;
        if (frame.contentWindow !== event.source) continue;
        if (data.type === 'cms-form:height' && typeof data.height === 'number' && data.height > 0 && data.height < 100000) {
          frame.height = String(Math.ceil(data.height));
          if (typeof data.title === 'string' && data.title) frame.title = data.title.slice(0, 200);
        } else if (data.type === 'cms-form:step') {
          var top = frame.getBoundingClientRect().top;
          if (top < 0 || top > window.innerHeight) frame.scrollIntoView({ block: 'start', behavior: 'smooth' });
        } else if (data.type === 'cms-form:submitted') {
          var detail = { slug: frame.getAttribute('data-cms-form'), id: typeof data.id === 'string' ? data.id : undefined };
          // Not bubbling: window gets its own (a bubbling one would reach window listeners twice).
          entry.script.dispatchEvent(new CustomEvent('cms-form:submitted', { detail: detail }));
          window.dispatchEvent(new CustomEvent('cms-form:submitted', { detail: detail }));
        }
      }
    });
  }

  var scripts = document.querySelectorAll('script[data-form]');
  for (var j = 0; j < scripts.length; j++) {
    if (scripts[j].src && new URL(scripts[j].src, location.href).origin === origin) mount(scripts[j]);
  }
})();
`
}
