/**
 * Homepage widgets with the project's key numbers. Each widget reads
 * `GET /dashboard-stats/<id>` and is shown only to admins whose roles can
 * read the data behind it (shared/widgets.ts). The default arrangement comes
 * from the server (server/layout.ts); admins can still move, resize, remove
 * and re-add every widget.
 */
import type { ComponentType } from 'react';
import type { StrapiApp } from '@strapi/strapi/admin';
import { Calendar, Heart, Images, Layout, Mail, Server, TrendUp, User } from '@strapi/icons';

import { PLUGIN_ID, STATS_WIDGETS, UID, type StatsWidgetId } from '../../shared/widgets';

const list = (uid: string) => `/content-manager/collection-types/${uid}`;

const WIDGETS: Record<
  StatsWidgetId,
  {
    icon: typeof Mail;
    link?: { label: string; href: string };
    component: () => Promise<ComponentType>;
  }
> = {
  inbox: {
    icon: Mail,
    link: { label: 'Open messages', href: list(UID.contactMessage) },
    component: async () => (await import('./widgets/Inbox')).InboxWidget,
  },
  health: {
    icon: Heart,
    component: async () => (await import('./widgets/Health')).HealthWidget,
  },
  content: {
    icon: Layout,
    link: { label: 'Content Manager', href: '/content-manager' },
    component: async () => (await import('./widgets/Content')).ContentWidget,
  },
  events: {
    icon: Calendar,
    link: { label: 'All events', href: list(UID.event) },
    component: async () => (await import('./widgets/Events')).EventsWidget,
  },
  activity: {
    icon: TrendUp,
    component: async () => (await import('./widgets/Activity')).ActivityWidget,
  },
  users: {
    icon: User,
    link: { label: 'All users', href: list(UID.user) },
    component: async () => (await import('./widgets/Users')).UsersWidget,
  },
  media: {
    icon: Images,
    link: { label: 'Media Library', href: '/plugins/upload' },
    component: async () => (await import('./widgets/Media')).MediaWidget,
  },
  system: {
    icon: Server,
    link: { label: 'Settings', href: '/settings/application-infos' },
    component: async () => (await import('./widgets/System')).SystemWidget,
  },
};

export default {
  register(app: StrapiApp) {
    app.registerPlugin({ id: PLUGIN_ID, name: 'Dashboard stats' });

    app.widgets.register(
      STATS_WIDGETS.map(({ id, title, permissions }) => {
        const { icon, link, component } = WIDGETS[id];
        return {
          id,
          pluginId: PLUGIN_ID,
          icon,
          title: { id: `${PLUGIN_ID}.widget.${id}.title`, defaultMessage: title },
          ...(link && { link: { label: { id: `${PLUGIN_ID}.widget.${id}.link`, defaultMessage: link.label }, href: link.href } }),
          permissions,
          component,
        };
      }),
    );
  },
};
