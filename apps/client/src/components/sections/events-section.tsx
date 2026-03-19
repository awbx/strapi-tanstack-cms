/**
 * Events Section component
 * Renders a preview of upcoming events embedded in a page dynamic zone.
 * Event data is fetched by the parent route — this section renders
 * the CMS-configured title, description, and a link to the full listing.
 */

import type { SectionsEventsSection } from "@/lib/strapi/generated/types";
import { Link } from "@/components/links/link";

export function EventsSection(data: SectionsEventsSection) {
  return (
    <section className="py-16 bg-gray-50">
      <div className="container mx-auto">
        {data.title && (
          <h2 className="text-3xl font-bold mb-4">{data.title}</h2>
        )}
        {data.description && (
          <p className="text-gray-600 mb-8 max-w-2xl">{data.description}</p>
        )}
        <p className="text-gray-400 italic mb-6">
          {data.upcomingOnly ? "Upcoming events" : "Events"} will appear here
          (up to {data.eventsCount ?? 3}).
        </p>
        {data.viewAllLink && <Link {...data.viewAllLink} />}
      </div>
    </section>
  );
}
