import {
  HeadContent,
  Scripts,
  createRootRoute,
  Outlet,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";
// import { createServerFn } from '@tanstack/start/server'
import { strapiClient } from "@/lib/strapi/fetcher";
import { globalPopulate } from "@/lib/strapi/populations";
import type {
  StrapiSingleResponse,
  StrapiGlobal,
} from "@/lib/strapi/generated/types";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";

import appCss from "../styles.css?url";
import { createServerFn } from "@tanstack/react-start";

/**
 * Server function to fetch global settings from Strapi
 */
const getGlobalSettings = createServerFn({ method: "GET" }).handler(
  async () => {
    console.log("[Server] Fetching global settings from Strapi");

    const response = await strapiClient<StrapiSingleResponse<StrapiGlobal>>(
      "global",
      {
        populate: globalPopulate,
      }
    );

    if (!response?.data) {
      console.warn("[Server] Global settings not found in Strapi");
      return null;
    }

    // In Strapi v5, data is returned directly (no attributes wrapper)
    const global = response.data;

    console.log("[Server] Global settings loaded");
    return global;
  }
);

export const Route = createRootRoute({
  loader: async () => {
    const global = await getGlobalSettings();
    return { global };
  },

  head: ({ loaderData }) => {
    const { global } = loaderData ?? { global: null };

    return {
      meta: [
        {
          charSet: "utf-8",
        },
        {
          name: "viewport",
          content: "width=device-width, initial-scale=1",
        },
        {
          title: global?.metadata?.metaTitle ?? "TanStack Start + Strapi",
        },
        {
          name: "description",
          content: global?.metadata?.metaDescription ?? "",
        },
      ],
      links: [
        {
          rel: "stylesheet",
          href: appCss,
        },
        ...(global?.favicon
          ? [
              {
                rel: "icon",
                href: `${
                  import.meta.env.VITE_STRAPI_URL ?? "http://localhost:1337"
                }${global.favicon.url}`,
              },
            ]
          : []),
      ],
    };
  },

  component: RootComponent,
});

function RootComponent() {
  const { global } = Route.useLoaderData() ?? { global: null };

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {/* Render notification banner if exists */}
        {global?.notificationBanner && (
          <div className="bg-blue-600 text-white text-center py-2 text-sm">
            {/* TODO: Render notification banner component */}
            <div
              dangerouslySetInnerHTML={{
                __html: global.notificationBanner.text || "",
              }}
            />
          </div>
        )}

        {/* Render navbar from Strapi */}
        {global?.navbar && <Navbar {...global.navbar} />}

        {/* Main content */}
        <main>
          <Outlet />
        </main>

        {/* Render footer from Strapi */}
        {global?.footer && <Footer {...global.footer} />}

        {/* Dev tools */}
        <TanStackDevtools
          config={{
            position: "bottom-right",
          }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  );
}
