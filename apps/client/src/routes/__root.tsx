import { TanStackDevtools } from "@tanstack/react-devtools";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import {
  createRootRouteWithContext,
  Outlet,
  redirect,
  Scripts,
  useMatches,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { AUTH_FEATURES, CONSENT_FEATURES } from "@cms/shared";
import { NuqsAdapter } from "nuqs/adapters/tanstack-router";
import { useEffect, useMemo } from "react";
import { NotificationBanner } from "@/components/elements/notification-banner";
import { isBannerDismissed, readBannerCookie, visibleAnnouncements } from "@/lib/banner-dismissal";
import { Footer } from "@/components/layout/footer";
import { Navbar } from "@/components/layout/navbar";
import { authClient } from "@/lib/auth/client";
import { profileSkipQueryOptions } from "@/lib/auth/profile-skip";
import { PreviewBanner } from "@/components/preview-banner";
import { previewQueries } from "@/lib/preview/queries";
import { SiteHeadContent } from "@/components/meta/site-head-content";
import { ogLocale, seoSiteOf, siteNameOf } from "@/lib/utils/meta";
import { siteJsonLd } from "@/lib/utils/json-ld";
import { TopLoader } from "@/components/layout/top-loader";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/layout/skip-link";
import { SiteConsent } from "@/components/consent/site-consent";
import { readConsentRequest } from "@/lib/consent/cookie";
import { Toaster } from "@/components/ui/sonner";
import { normalizeStrapiUrl } from "@/lib/utils/url";
import { LocalizeHrefContext, localeQueries, localizerFor, readLocaleCookie, rememberPageLocale, unlocalizedPageLocale, useLocale } from "@/lib/i18n/queries";
import { I18nProvider } from "@/lib/i18n/use-t";
import { localizeHref, resolveLocale, setLocaleConfig } from "@/lib/i18n/locales";
import { readSiteOrigin } from "@/lib/i18n/seo";
import { readSiteIndexing, siteRobotsMeta } from "@/lib/seo/site-indexing";
import { feedPath } from "@/lib/seo/feed";
import { readGone } from "@/lib/redirects/gone";
import { GonePage } from "@/components/status/error-page";

import appCss from "../styles.css?url";
import { consentQueries, globalQueries, navigationQueries } from "./-queries";

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  /*
   * Per navigation, into the query cache, for the server render and every
   * loader:
   * - the session: the server renders the signed-in UI (useSession, <Can>)
   *   and hands it to the browser with the page, so it does not render signed
   *   out first and flip after an /auth/me round trip. Stale data is used at
   *   once and refreshed in the background. Guards read it from the context.
   * - preview mode (Strapi's "Open preview"): the page, article and event
   *   routes then load the editor's version.
   * - the page's language (lib/i18n): its URL prefix (`/fr/...`), else
   *   Strapi's default locale. Every content query is in it.
   */
  beforeLoad: async (options) => {
    const { context: { queryClient }, location } = options;
    const localeConfig = await queryClient.ensureQueryData(localeQueries.config());
    // What the router matches URLs against, kept up to date in the browser.
    setLocaleConfig(localeConfig);
    const { locale: pathLocale, prefix, path } = resolveLocale(location.pathname, localeConfig);
    // The default locale has no prefix: /en/about → /about.
    if (prefix === localeConfig.defaultLocale) {
      throw redirect({ href: `${path}${location.searchStr}${location.hash ? `#${location.hash}` : ""}`, statusCode: 301 });
    }
    // `/` for a visitor who chose another language in the switch: its home
    // page. On the server only (the cookie is read there; the browser never
    // redirects), so choosing the default language again shows `/`.
    if (location.pathname === "/") {
      const remembered = await readLocaleCookie(localeConfig);
      if (remembered && remembered !== localeConfig.defaultLocale) {
        throw redirect({ href: localizeHref("/", remembered, localeConfig), statusCode: 307, headers: { "cache-control": "private, no-store", vary: "Cookie" } });
      }
    }

    // Pages outside the localized routes (auth, account, requests) are in
    // the language the visitor was reading (lib/i18n/queries.ts).
    const localized = prefix !== null || (options as unknown as { matches: ReadonlyArray<{ routeId: string }> }).matches.some((m) => m.routeId.startsWith("/{-$locale}"));
    // A preload (link hover) is not a visit: it writes nothing.
    const locale = localized ? pathLocale : await unlocalizedPageLocale(localeConfig, { write: options.cause !== "preload" });

    const [session, profileSkippedFor, preview, siteOrigin, gone] = await Promise.all([
      AUTH_FEATURES.enabled
        ? queryClient
            .ensureQueryData({ ...authClient.sessionQueryOptions(), revalidateIfStale: true })
            .catch(() => null)
        : null,
      // "Skip for now" (httpOnly cookie, read by the server): for the _protected guard.
      AUTH_FEATURES.enabled ? queryClient.ensureQueryData(profileSkipQueryOptions()).catch(() => null) : null,
      queryClient.ensureQueryData(previewQueries.state()),
      readSiteOrigin(),
      // A path marked gone (410) in Strapi's redirects (lib/redirects): the "gone" page instead of the route's.
      readGone(),
    ]);
    return { session, profileSkippedFor, preview, locale, localized, localeConfig, siteOrigin, gone };
  },

  /*
   * The layout's data. Not fatal when Strapi has no global entry yet (fresh
   * database, SKIP_SEED): the QueryCache reports the error and the layout
   * renders without it, so the rest of the app still works.
   */
  loader: async ({ context: { queryClient, locale, localeConfig, siteOrigin, gone } }) => {
    const lang = { locale, defaultLocale: localeConfig.defaultLocale };
    const [global, bannerCookie] = await Promise.all([
      queryClient.ensureQueryData(globalQueries.settings(lang)).catch(() => null),
      // Read for the server render too: a dismissed bar is never rendered.
      readBannerCookie(),
      queryClient.ensureQueryData(navigationQueries.menu("main-nav", locale, lang.defaultLocale)),
      queryClient.ensureQueryData(navigationQueries.menu("footer-nav", locale, lang.defaultLocale)),
    ]);
    // Cookie consent (lib/consent): the banner's texts, and the visitor's
    // answer (cms_consent) and GPC, so the server renders the right state.
    const [consentRequest] = CONSENT_FEATURES.enabled
      ? await Promise.all([readConsentRequest(), queryClient.ensureQueryData(consentQueries.settings(lang)).catch(() => null)])
      : [null];
    const settings = global?.data ?? null;
    return {
      metaTitle: settings?.metadata?.metaTitle ?? null,
      metaDescription: settings?.metadata?.metaDescription ?? null,
      faviconUrl: settings?.favicon ? normalizeStrapiUrl(settings.favicon.url) : null,
      bannerCookie,
      consentRequest,
      gone,
      // Site name, logo, origin: og:site_name and the Organization/WebSite JSON-LD.
      site: settings ? seoSiteOf(settings, { siteOrigin, locale, localeConfig }) : null,
      // The page language's RSS feed (lib/seo/feed.ts), for feed readers' discovery.
      feed: { href: feedPath(locale, localeConfig), title: `${siteNameOf(settings?.metaTitleSuffix)} articles` },
    };
  },

  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: loaderData?.metaTitle ?? "Acme" },
      { name: "description", content: loaderData?.metaDescription ?? "" },
      // Off outside production (SITE_INDEXING): noindex on every page.
      ...siteRobotsMeta(readSiteIndexing() && !loaderData?.gone),
      ...(loaderData?.site
        ? [{ property: "og:site_name", content: loaderData.site.name }, { property: "og:locale", content: ogLocale(loaderData.site.locale) }, ...siteJsonLd(loaderData.site)]
        : []),
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // Public URL: absolute when the media live in the bucket (the platform).
      ...(loaderData?.faviconUrl ? [{ rel: "icon", href: loaderData.faviconUrl }] : []),
      ...(loaderData?.feed ? [{ rel: "alternate", type: "application/rss+xml", title: loaderData.feed.title, href: loaderData.feed.href }] : []),
    ],
    // The browser's runtime config (error tracking), before the app's
    // module scripts run.
    scripts: [{ src: "/app-config" }],
  }),

  component: RootComponent,
});

function RootComponent() {
  // useQuery, not useSuspenseQuery: without global data the layout renders
  // bare rather than failing every page (see the loader).
  const { locale, config } = useLocale();
  const localized = Route.useRouteContext({ select: (c) => c.localized });
  // What a link to an unlocalized page (sign-in, account) keeps (lib/i18n/queries.ts).
  useEffect(() => {
    if (localized) rememberPageLocale(locale);
  }, [locale, localized]);
  const lang = { locale, defaultLocale: config.defaultLocale };
  const global = useQuery(globalQueries.settings(lang)).data?.data ?? null;
  const mainNav = useQuery(navigationQueries.menu("main-nav", locale, lang.defaultLocale)).data ?? [];
  const footerNav = useQuery(navigationQueries.menu("footer-nav", locale, lang.defaultLocale)).data ?? [];
  const announcements = visibleAnnouncements(global?.notificationBanner);
  const { bannerCookie, consentRequest, gone } = Route.useLoaderData();
  const localize = useMemo(() => localizerFor(locale, config), [locale, config]);
  // A route without the site's chrome (a form's embed: staticData.bare).
  const bare = useMatches({ select: (matches) => matches.some((match) => match.staticData?.bare === true) });

  return (
    // suppressHydrationWarning: the head's theme script (lib/theme) sets
    // `class` and `style` on <html> before hydration; React leaves them be.
    <html lang={locale} suppressHydrationWarning>
      <head>
        <SiteHeadContent siteName={siteNameOf(global?.metaTitleSuffix)} />
      </head>
      <body>
        {/* The first Tab stop: past the banners and menus to the content. */}
        {!bare && <SkipLink locale={locale} />}
        {!bare && <TopLoader />}
        <LocalizeHrefContext.Provider value={localize}>
        <I18nProvider locale={locale} defaultLocale={config.defaultLocale}>
        <NuqsAdapter>
        <SiteConsent lang={lang} request={consentRequest} banner={!bare}>
          {bare ? (
            <main id={MAIN_CONTENT_ID} tabIndex={-1} className="outline-none">
              <Outlet />
            </main>
          ) : (
          <>
          <PreviewBanner />

          {announcements.length > 0 && (
            <NotificationBanner items={announcements} dismissed={isBannerDismissed(bannerCookie, announcements)} />
          )}

          <Navbar
            items={mainNav}
            logo={global?.navbar?.logo ?? null}
            logoDark={global?.navbar?.logoDark ?? null}
            button={global?.navbar?.button ?? null}
          />

          <main id={MAIN_CONTENT_ID} tabIndex={-1} className="outline-none">
            {gone ? <GonePage /> : <Outlet />}
          </main>

          <Footer
            items={footerNav}
            logo={global?.footer?.logo ?? null}
            logoDark={global?.footer?.logoDark ?? null}
            smallText={global?.footer?.smallText ?? null}
            newsletter={global?.footer ? { enabled: global.footer.newsletterEnabled, title: global.footer.newsletterTitle, text: global.footer.newsletterText } : null}
          />
          </>
          )}
        </SiteConsent>
        </NuqsAdapter>
        </I18nProvider>
        </LocalizeHrefContext.Provider>

        {/* Toasts (sonner): confirmations that outlive a navigation. */}
        <Toaster position="top-center" richColors closeButton />

        <TanStackDevtools
          config={{ position: "bottom-right" }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
            {
              name: "TanStack Query",
              render: <ReactQueryDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  );
}
