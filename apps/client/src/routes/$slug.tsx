/**
 * Dynamic route for Strapi pages
 * Handles all page slugs like /about, /services, /contact, etc.
 */

import { createFileRoute } from "@tanstack/react-router";
import { BlockManager } from "@/components/block-manager";
import { strapiClient } from "@/lib/strapi/fetcher";
import type {
  StrapiCollectionResponse,
  StrapiPage,
} from "@/lib/strapi/generated/types";
import { pagePopulate } from "@/lib/strapi/populations";

/**
 * Fetch a page by slug from Strapi
 */
async function fetchPageBySlug(slug: string): Promise<StrapiPage> {
  console.log(`[Server] Fetching page with slug: "${slug}"`);

  const response = await strapiClient<StrapiCollectionResponse<StrapiPage>>(
    "pages",
    {
      filters: { slug },
      populate: pagePopulate,
    }
  );

  if (!response?.data || response.data.length === 0) {
    console.error(`[Server] Page not found: "${slug}"`);
    throw new Error("Page not found");
  }

  // In Strapi v5, data is returned directly (no attributes wrapper)
  const page = response.data[0];

  console.log(`[Server] Page found: ${page.metadata?.metaTitle ?? slug}`);
  return page;
}

/**
 * Route definition for dynamic pages
 */
export const Route = createFileRoute("/$slug")({
  loader: async ({ params }) => {
    const page = await fetchPageBySlug(params.slug);
    return { page };
  },

  head: ({ loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          {
            charSet: "utf-8",
          },
          {
            title: "Page Not Found",
          },
        ],
      };
    }
    const { page } = loaderData;

    return {
      meta: [
        {
          title: page.metadata?.metaTitle ?? page.shortName ?? "Page",
        },
        {
          name: "description",
          content: page.metadata?.metaDescription ?? "",
        },
        // Open Graph tags
        {
          property: "og:title",
          content: page.metadata?.metaTitle ?? page.shortName ?? "Page",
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

  component: PageComponent,

  errorComponent: ({ error }) => (
    <div className="container mx-auto py-16 text-center">
      <h1 className="text-4xl font-bold mb-4">Page Not Found</h1>
      <p className="text-gray-600 mb-8">{error.message}</p>
      <a href="/" className="text-blue-600 hover:underline">
        Go back home
      </a>
    </div>
  ),
});

/**
 * Page component that renders dynamic sections from Strapi
 */
function PageComponent() {
  const { page } = Route.useLoaderData();

  if (!page.contentSections || page.contentSections.length === 0) {
    return (
      <div className="container mx-auto py-16">
        <p className="text-gray-500 text-center">
          This page has no content yet.
        </p>
      </div>
    );
  }

  return <BlockManager sections={page.contentSections} />;
}
