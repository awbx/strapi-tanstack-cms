import { TanStackDevtools } from "@tanstack/react-devtools";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
// import { createServerFn } from '@tanstack/start/server'
import { Footer } from "@/components/layout/footer";
import { Navbar } from "@/components/layout/navbar";
import { strapiClient } from "@/lib/strapi/fetcher";
import type {
  StrapiGlobal,
  StrapiSingleResponse,
} from "@/lib/strapi/generated/types";
import { globalPopulate } from "@/lib/strapi/populations";

import { createServerFn } from "@tanstack/react-start";
import appCss from "../styles.css?url";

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
    if (!loaderData?.global) {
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
            // TODO: change it to something more appropriate
            title: "Project Name",
          },
        ],
        links: [
          {
            rel: "stylesheet",
            href: appCss,
          },
        ],
      };
    }

    const { global } = loaderData;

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
          // TODO: change it to something more appropriate
          title: global.metadata?.metaTitle ?? "Project Name",
        },
        {
          name: "description",
          content: global.metadata?.metaDescription ?? "",
        },
      ],
      links: [
        {
          rel: "stylesheet",
          href: appCss,
        },
        ...(global.favicon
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
  const { global } = Route.useLoaderData();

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
