/**
 * Homepage route
 * Fetches page data from Strapi with slug '' or 'home'
 */

import { BlockManager } from "@/components/block-manager";
import { strapiClient } from "@/lib/strapi/fetcher";
import type {
  StrapiCollectionResponse,
  StrapiPage,
} from "@/lib/strapi/generated/types";
import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";

/**
 * Server function to fetch the homepage from Strapi
 * Tries both empty slug and 'home' slug
 */
const getHomepage = createServerFn({ method: "GET" }).handler(async () => {
  console.log("[Server] Fetching homepage from Strapi");

  // Try with empty slug first
  // Temporarily use wildcard populate for testing
  let response = await strapiClient<StrapiCollectionResponse<StrapiPage>>(
    "pages",
    {
      filters: { slug: "" },
      populate: {
        contentSections: { populate: "*" },
        metadata: { populate: "*" },
      },
    }
  );

  // If not found, try 'home' slug
  if (!response?.data || response.data.length === 0) {
    response = await strapiClient<StrapiCollectionResponse<StrapiPage>>(
      "pages",
      {
        filters: { slug: "home" },
        populate: {
          contentSections: { populate: "*" },
          metadata: { populate: "*" },
        },
      }
    );
  }

  if (!response?.data || response.data.length === 0) {
    console.error("[Server] Homepage not found in Strapi");
    return null;
  }

  // In Strapi v5, data is returned directly (no attributes wrapper)
  const page = response.data[0];

  return page;
});

export const Route = createFileRoute("/")({
  loader: async () => {
    const page = await getHomepage();
    return { page };
  },

  head: ({ loaderData }) => {
    const { page } = loaderData ?? { page: null };

    if (!page) {
      return {
        meta: [{ title: "Home" }],
      };
    }

    return {
      meta: [
        {
          title: page.metadata?.metaTitle ?? "Home",
        },
        {
          name: "description",
          content: page.metadata?.metaDescription ?? "",
        },
        // Open Graph tags
        {
          property: "og:title",
          content: page.metadata?.metaTitle ?? "Home",
        },
        {
          property: "og:description",
          content: page.metadata?.metaDescription ?? "",
        },
        ...(page.metadata?.shareImage
          ? [
              {
                property: "og:image",
                content: `${
                  import.meta.env.VITE_STRAPI_URL ?? "http://localhost:1337"
                }${page.metadata.shareImage.url}`,
              },
            ]
          : []),
        // Twitter Card tags
        {
          name: "twitter:card",
          content: page.metadata?.twitterCardType ?? "summary",
        },
        ...(page.metadata?.twitterUsername
          ? [
              {
                name: "twitter:site",
                content: `@${page.metadata.twitterUsername}`,
              },
            ]
          : []),
      ],
    };
  },

  component: HomePage,
});

function HomePage() {
  const { page } = Route.useLoaderData() ?? { page: null };

  // Show message if no homepage found in Strapi
  if (!page) {
    return (
      <div className="container mx-auto py-16 text-center">
        <h1 className="text-4xl font-bold mb-4">Welcome</h1>
        <p className="text-gray-600 mb-8">
          No homepage found in Strapi. Create a page with slug "" or "home" in
          Strapi to get started.
        </p>
        <p className="text-sm text-gray-500">
          Tip: Run{" "}
          <code className="px-2 py-1 bg-gray-100 rounded">
            npm run cms-sync
          </code>{" "}
          to sync your components.
        </p>
      </div>
    );
  }

  // Show message if page has no sections
  if (!page.contentSections || page.contentSections.length === 0) {
    return (
      <div className="container mx-auto py-16 text-center">
        <h1 className="text-4xl font-bold mb-4">{page.shortName ?? "Home"}</h1>
        <p className="text-gray-600">
          This page has no content sections yet. Add sections in Strapi to build
          your homepage.
        </p>
      </div>
    );
  }

  // Render dynamic sections from Strapi
  return <BlockManager sections={page.contentSections} />;
}
