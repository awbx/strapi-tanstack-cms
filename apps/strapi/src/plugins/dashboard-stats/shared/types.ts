/**
 * Answers of the stats routes (`GET /dashboard-stats/<widget>`), as the admin
 * widgets read them. Dates are ISO strings; daily series are UTC days.
 */

/** One value per UTC day, oldest first, ending today. */
export interface DailySeries {
  from: string;
  values: number[];
}

export type EntryStatus = 'draft' | 'published' | 'modified';

export interface StatusCounts {
  /** Localized entries (one per document and locale). */
  entries: number;
  published: number;
  /** Never published. */
  draft: number;
  /** Published, with later draft changes. */
  modified: number;
}

export interface ContentTypeStats extends StatusCounts {
  uid: string;
  label: string;
  listUrl: string;
  draftAndPublish: boolean;
  localized: boolean;
  /** Distinct documents (any locale). */
  documents: number;
  byLocale: Record<string, StatusCounts>;
}

export interface LocaleInfo {
  code: string;
  name: string;
  isDefault: boolean;
}

export interface ContentStats {
  locales: LocaleInfo[];
  types: ContentTypeStats[];
}

export interface RecentEdit {
  uid: string;
  typeLabel: string;
  documentId: string;
  locale: string | null;
  title: string;
  updatedAt: string;
  editor: string | null;
  status: EntryStatus | null;
  url: string;
}

export interface ActivityStats {
  days: number;
  created: DailySeries;
  updated: DailySeries;
  published: DailySeries;
  totals: { created: number; updated: number; published: number };
  recent: RecentEdit[];
}

export interface EventItem {
  documentId: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  location: string | null;
  locale: string | null;
  published: boolean;
  cancelled: boolean;
  url: string;
}

export interface EventsStats {
  upcoming: number;
  ongoing: number;
  past: number;
  unscheduled: number;
  next: EventItem[];
  listUrl: string;
}

export type MessageStatus = 'new' | 'read' | 'answered' | 'spam';

export interface InboxMessage {
  documentId: string;
  subject: string;
  name: string;
  createdAt: string;
  status: MessageStatus;
  url: string;
}

export interface InboxStats {
  total: number;
  byStatus: Record<MessageStatus, number>;
  newThisWeek: number;
  /** Messages received per day, spam excluded. */
  series: DailySeries;
  latest: InboxMessage[];
  listUrl: string;
  /** Null without read access to lead-form submissions. */
  leads: null | {
    total: number;
    newThisWeek: number;
    /** `seen`, `contacted`, `ignored`, and `unset` for no status yet. */
    byStatus: Record<string, number>;
    listUrl: string;
  };
}

export interface ProviderCount {
  provider: string;
  users: number;
}

export interface UsersStats {
  total: number;
  newThisWeek: number;
  newThisMonth: number;
  /** Sign-ups per day. */
  series: DailySeries;
  confirmed: number;
  unconfirmed: number;
  blocked: number;
  /** How accounts were created (`user.provider`). */
  providers: ProviderCount[];
  /** Sign-in methods linked to accounts (auth-extras identities); null when the plugin is off. */
  identities: ProviderCount[] | null;
  profileCompleted: number;
  newsletter: number;
  /** Newsletter subscribers (visitors and users alike); null without the newsletter type. */
  subscribers: { subscribed: number; pending: number; listUrl: string } | null;
  listUrl: string;
}

export type MediaKind = 'image' | 'video' | 'audio' | 'document';

export interface MediaFile {
  documentId: string;
  name: string;
  mime: string;
  bytes: number;
  url: string;
}

export interface MediaStats {
  files: number;
  totalBytes: number;
  byKind: Record<MediaKind, { count: number; bytes: number }>;
  largest: MediaFile[];
  imagesMissingAlt: number;
  images: number;
  libraryUrl: string;
}

export interface SeoGap {
  uid: string;
  label: string;
  entries: number;
  missingMeta: number;
  missingShareImage: number;
  listUrl: string;
}

export interface BrokenNavItem {
  navigation: string;
  title: string;
  path: string;
}

export interface HealthStats {
  /** Draft (latest) versions of each localized entry. */
  seo: SeoGap[];
  withoutCover: Array<{ uid: string; label: string; count: number; listUrl: string }>;
  /** Null with a single locale. */
  singleLocale: null | {
    locales: number;
    types: Array<{ uid: string; label: string; count: number; documents: number; listUrl: string }>;
  };
  /** Null without read access to navigation. */
  navigation: null | { checked: number; broken: BrokenNavItem[]; url: string };
  /**
   * Media library images without usable alternative text (none, empty, or a
   * file name), and how many of them are attached to content. Null without
   * read access to the media library.
   */
  altText: null | { images: number; missing: number; inUse: number; url: string };
  /** Sum of the problems above. */
  issues: number;
}

export interface TokenInfo {
  name: string;
  type: string;
  expiresAt: string;
}

export interface SystemStats {
  strapiVersion: string;
  nodeVersion: string;
  environment: string;
  appVersion: string | null;
  database: string;
  uptimeSeconds: number;
  providers: { upload: string; email: string };
  features: Array<{ key: string; label: string; enabled: boolean; detail?: string }>;
  /** Null without read access to API tokens. Names only, never the keys. */
  apiTokens: null | { total: number; expiringSoon: TokenInfo[]; expired: TokenInfo[]; url: string };
}

export interface StatsMap {
  content: ContentStats;
  activity: ActivityStats;
  events: EventsStats;
  inbox: InboxStats;
  users: UsersStats;
  media: MediaStats;
  health: HealthStats;
  system: SystemStats;
}
