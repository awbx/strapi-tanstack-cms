/**
 * The dashboard's widgets, shared by the admin (registration) and the server
 * (route checks and the default homepage layout): one place says who may see
 * what.
 *
 * A widget is visible when the admin user holds every permission in
 * `permissions` (Strapi's own widget check, in the browser). Widgets over
 * several content types (`anyOf`) are registered with the bare action, and
 * the server answers only for the types the user can read (403 for none).
 */

export const PLUGIN_ID = 'dashboard-stats';

export const READ = 'plugin::content-manager.explorer.read';

export const UID = {
  article: 'api::article.article',
  event: 'api::event.event',
  page: 'api::page.page',
  category: 'api::category.category',
  contactMessage: 'api::contact-message.contact-message',
  leadFormSubmission: 'api::lead-form-submission.lead-form-submission',
  user: 'plugin::users-permissions.user',
} as const;

export const ACTION = {
  read: READ,
  mediaRead: 'plugin::upload.read',
  navigationRead: 'plugin::navigation.read',
  projectSettingsRead: 'admin::project-settings.read',
  apiTokensRead: 'admin::api-tokens.read',
} as const;

export interface WidgetPermission {
  action: string;
  subject?: string;
}

export type WidgetWidth = 4 | 6 | 8 | 12;

export type StatsWidgetId = 'inbox' | 'health' | 'content' | 'events' | 'activity' | 'users' | 'media' | 'system';

export interface StatsWidget {
  id: StatsWidgetId;
  title: string;
  /** All required (the admin's widget check). */
  permissions: WidgetPermission[];
  /** At least one required, checked by the server (multi-type widgets). */
  anyOf?: WidgetPermission[];
  /** Preferred width in the default layout (12-column grid). */
  width: WidgetWidth;
}

/** Content types the content, activity and health widgets cover (in this order). */
export const CONTENT_UIDS = [UID.article, UID.event, UID.page, UID.category] as const;

const readAny = CONTENT_UIDS.map((subject) => ({ action: READ, subject }));

/** In default-layout order: what needs attention first. */
export const STATS_WIDGETS: StatsWidget[] = [
  { id: 'inbox', title: 'Inbox', permissions: [{ action: READ, subject: UID.contactMessage }], width: 6 },
  { id: 'health', title: 'Content health', permissions: [{ action: READ }], anyOf: readAny, width: 6 },
  { id: 'content', title: 'Content overview', permissions: [{ action: READ }], anyOf: readAny, width: 8 },
  { id: 'events', title: 'Upcoming events', permissions: [{ action: READ, subject: UID.event }], width: 4 },
  { id: 'activity', title: 'Publishing activity', permissions: [{ action: READ }], anyOf: readAny, width: 6 },
  { id: 'users', title: 'Users', permissions: [{ action: READ, subject: UID.user }], width: 6 },
  { id: 'media', title: 'Media library', permissions: [{ action: ACTION.mediaRead }], width: 6 },
  { id: 'system', title: 'System', permissions: [{ action: ACTION.projectSettingsRead }], width: 6 },
];

export const widgetUid = (id: string) => `plugin::${PLUGIN_ID}.${id}`;

export interface LayoutEntry {
  uid: string;
  width: WidgetWidth;
  permissions: WidgetPermission[];
  anyOf?: WidgetPermission[];
}

/**
 * The default homepage (for an admin who has not arranged theirs): these
 * widgets, in this order, kept to those the user may see. Strapi's own
 * "Last published entries" stays next to the activity chart; "Last edited
 * entries" (the activity widget lists edits with their editor) and
 * "Entries" (the content overview) are left out but stay in "Add widget".
 * Widgets of other plugins that are not listed here are in "Add widget" too.
 */
export const DEFAULT_LAYOUT: LayoutEntry[] = [
  ...STATS_WIDGETS.slice(0, 5).map(({ id, width, permissions, anyOf }) => ({ uid: widgetUid(id), width, permissions, anyOf })),
  { uid: 'plugin::content-manager.last-published-entries', width: 6, permissions: [{ action: READ }] },
  ...STATS_WIDGETS.slice(5).map(({ id, width, permissions, anyOf }) => ({ uid: widgetUid(id), width, permissions, anyOf })),
  // The example workflow's queue (feat/workflow-example), when that plugin is installed.
  { uid: 'plugin::workflow-example.requests', width: 6, permissions: [{ action: 'plugin::workflow-example.read' }] },
];

/**
 * Packs widths into rows of 12 columns with Strapi's sizes (4, 6, 8, 12):
 * a widget that does not fit starts a new row, and the last widget of an
 * unfilled row widens to fill it (two thirds pair up as halves).
 */
export function packRows(widths: WidgetWidth[]): WidgetWidth[] {
  const out: WidgetWidth[] = [];
  let row: number[] = [];
  const close = () => {
    const used = row.reduce((a, b) => a + b, 0);
    if (row.length === 1) row[0] = 12;
    else if (row.length === 2 && used < 12) {
      if (row[0] === 4 && row[1] === 4) row = [6, 6];
      else row[1] = 12 - row[0];
    }
    out.push(...(row as WidgetWidth[]));
    row = [];
  };
  for (const width of widths) {
    if (row.reduce((a, b) => a + b, 0) + width > 12) close();
    row.push(width);
  }
  if (row.length) close();
  return out;
}
