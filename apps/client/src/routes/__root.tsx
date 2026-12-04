import { TanStackDevtools } from "@tanstack/react-devtools";
import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { NuqsAdapter } from "nuqs/adapters/tanstack-router";
import { Footer } from "@/components/layout/footer";
import { Navbar } from "@/components/layout/navbar";
import { strapiClient } from "@/lib/strapi/fetcher";
import { fetchNavigation } from "@/lib/strapi/navigation";
import type {
  StrapiGlobal,
  StrapiSingleResponse,
  NavigationItem,
} from "@/lib/strapi/generated/types";
import { globalPopulate } from "@/lib/strapi/populations";
import { buildImageUrl } from "@/lib/strapi/media";

import { createServerFn } from "@tanstack/react-start";
import appCss from "../styles.css?url";

const getGlobalSettings = createServerFn({ method: "GET" }).handler(
  async () => {
    const [globalResponse, mainNav, footerNav] = await Promise.all([
      strapiClient<StrapiSingleResponse<StrapiGlobal>>("global", {
        populate: globalPopulate,
      }),
      fetchNavigation("main-nav"),
      fetchNavigation("footer-nav"),
    ]);

    return {
      global: globalResponse?.data ?? null,
      mainNav,
      footerNav,
    };
  }
);

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  loader: async () => getGlobalSettings(),

  head: ({ loaderData }) => {
    const global = loaderData?.global ?? null;

    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title: global?.metadata?.metaTitle ?? "Project Name" },
        {
          name: "description",
          content: global?.metadata?.metaDescription ?? "",
        },
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        ...(global?.favicon
          ? [
              {
                rel: "icon",
                // Absolute when the media live in the bucket (the platform).
                href: buildImageUrl(global.favicon),
              },
            ]
          : []),
      ],
      // The browser's runtime config (error tracking), before the app's
      // module scripts run.
      scripts: [{ src: "/app-config" }],
    };
  },

  component: RootComponent,
});

function RootComponent() {
  const { global, mainNav, footerNav } = Route.useLoaderData() ?? {
    global: null,
    mainNav: [] as NavigationItem[],
    footerNav: [] as NavigationItem[],
  };

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <NuqsAdapter>
          {global?.notificationBanner && (
            <div className="bg-blue-600 text-white text-center py-2 text-sm">
              <div
                dangerouslySetInnerHTML={{
                  __html: global.notificationBanner.text || "",
                }}
              />
            </div>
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
