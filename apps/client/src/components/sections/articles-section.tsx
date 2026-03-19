/**
 * Articles Section component
 * Renders a preview of latest articles embedded in a page dynamic zone.
 * Article data is fetched by the parent route — this section renders
 * the CMS-configured title, description, and a link to the full listing.
 */

import type { SectionsArticlesSection } from "@/lib/strapi/generated/types";
import { Link } from "@/components/links/link";

export function ArticlesSection(data: SectionsArticlesSection) {
  return (
    <section className="py-16">
      <div className="container mx-auto">
        {data.title && (
          <h2 className="text-3xl font-bold mb-4">{data.title}</h2>
        )}
        {data.description && (
          <p className="text-gray-600 mb-8 max-w-2xl">{data.description}</p>
        )}
        <p className="text-gray-400 italic mb-6">
          Articles will appear here (up to {data.articlesCount ?? 3}).
        </p>
        {data.viewAllLink && <Link {...data.viewAllLink} />}
      </div>
    </section>
  );
}
