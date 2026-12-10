import { TanStackDevtools } from "@tanstack/react-devtools";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { AUTH_FEATURES } from "@cms/shared";
import { NuqsAdapter } from "nuqs/adapters/tanstack-router";
import { NotificationBanner } from "@/components/elements/notification-banner";
import { isBannerDismissed, readBannerCookie, visibleAnnouncements } from "@/lib/banner-dismissal";
import { Footer } from "@/components/layout/footer";
import { Navbar } from "@/components/layout/navbar";
import { authClient } from "@/lib/auth/client";
import { profileSkipQueryOptions } from "@/lib/auth/profile-skip";
import { PreviewBanner } from "@/components/preview-banner";
import { previewQueries } from "@/lib/preview/queries";
import { TopLoader } from "@/components/layout/top-loader";
import { Toaster } from "@/components/ui/sonner";
import { normalizeStrapiUrl } from "@/lib/utils/url";

import appCss from "../styles.css?url";
import { globalQueries, navigationQueries } from "./-queries";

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
   */
  beforeLoad: async ({ context: { queryClient } }) => {
    const [session, profileSkippedFor, preview] = await Promise.all([
      AUTH_FEATURES.enabled
        ? queryClient
            .ensureQueryData({ ...authClient.sessionQueryOptions(), revalidateIfStale: true })
            .catch(() => null)
        : null,
      // "Skip for now" (httpOnly cookie, read by the server): for the _protected guard.
      AUTH_FEATURES.enabled ? queryClient.ensureQueryData(profileSkipQueryOptions()).catch(() => null) : null,
      queryClient.ensureQueryData(previewQueries.state()),
    ]);
    return { session, profileSkippedFor, preview };
  },

  /*
   * The layout's data. Not fatal when Strapi has no global entry yet (fresh
   * database, SKIP_SEED): the QueryCache reports the error and the layout
   * renders without it, so the rest of the app still works.
   */
  loader: async ({ context: { queryClient } }) => {
    const [global, bannerCookie] = await Promise.all([
      queryClient.ensureQueryData(globalQueries.settings()).catch(() => null),
      // Read for the server render too: a dismissed bar is never rendered.
      readBannerCookie(),
      queryClient.ensureQueryData(navigationQueries.menu("main-nav")),
      queryClient.ensureQueryData(navigationQueries.menu("footer-nav")),
    ]);
    const settings = global?.data ?? null;
    return {
      metaTitle: settings?.metadata?.metaTitle ?? null,
      metaDescription: settings?.metadata?.metaDescription ?? null,
      faviconUrl: settings?.favicon ? normalizeStrapiUrl(settings.favicon.url) : null,
      bannerCookie,
    };
  },

  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: loaderData?.metaTitle ?? "Acme" },
      { name: "description", content: loaderData?.metaDescription ?? "" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // Public URL: absolute when the media live in the bucket (the platform).
      ...(loaderData?.faviconUrl ? [{ rel: "icon", href: loaderData.faviconUrl }] : []),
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
  const global = useQuery(globalQueries.settings()).data?.data ?? null;
  const mainNav = useQuery(navigationQueries.menu("main-nav")).data ?? [];
  const footerNav = useQuery(navigationQueries.menu("footer-nav")).data ?? [];
  const announcements = visibleAnnouncements(global?.notificationBanner);
  const { bannerCookie } = Route.useLoaderData();

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <TopLoader />
        <NuqsAdapter>
          <PreviewBanner />

          {announcements.length > 0 && (
            <NotificationBanner items={announcements} dismissed={isBannerDismissed(bannerCookie, announcements)} />
          )}

          <Navbar
            items={mainNav}
            logo={global?.navbar?.logo ?? null}
            button={global?.navbar?.button ?? null}
          />

          <main>
            <Outlet />
          </main>

          <Footer
            items={footerNav}
            logo={global?.footer?.logo ?? null}
            smallText={global?.footer?.smallText ?? null}
          />
        </NuqsAdapter>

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
