/**
 * Who may read which stats: the admin user's ability (CASL, as Strapi builds
 * it from their roles). Type-level checks: a permission with conditions
 * ("is creator") still lets its holder see the counts of every entry of the
 * type, as Strapi's own homepage widgets do.
 */
import { ACTION, CONTENT_UIDS, READ, UID, type StatsWidgetId, type WidgetPermission } from '../shared/widgets';
import type { Strapi } from './sql';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ability = any;

/** A permission without subject means "this action on anything", as in the admin's widget check. */
export function can(ability: Ability, { action, subject }: WidgetPermission): boolean {
  if (!ability) return false;
  if (subject) return ability.can(action, subject);
  if (ability.can(action)) return true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (ability.rules ?? []).some((rule: any) => !rule.inverted && [rule.action].flat().includes(action));
}

/** Content types of the overview widgets the user can read, in catalog order. */
export function readableContentTypes(strapi: Strapi, ability: Ability): string[] {
  return CONTENT_UIDS.filter((uid) => strapi.contentTypes[uid] && can(ability, { action: READ, subject: uid }));
}

const readable = (strapi: Strapi, ability: Ability, uid: string) => Boolean(strapi.contentTypes[uid]) && can(ability, { action: READ, subject: uid });

export interface Scope {
  types?: string[];
  leads?: boolean;
  navigation?: boolean;
  /** Read access to the media library (health: images without alternative text). */
  media?: boolean;
  tokens?: boolean;
}

/**
 * What the user may see of a widget, or null (403). The scope is also the
 * cache key: users with the same access share the cached answer.
 */
export function scopeFor(strapi: Strapi, ability: Ability, widget: StatsWidgetId): Scope | null {
  switch (widget) {
    case 'content':
    case 'activity': {
      const types = readableContentTypes(strapi, ability);
      return types.length ? { types } : null;
    }
    case 'health': {
      const types = readableContentTypes(strapi, ability);
      if (!types.length) return null;
      return {
        types,
        navigation: Boolean(strapi.plugin('navigation')) && can(ability, { action: ACTION.navigationRead }),
        media: can(ability, { action: ACTION.mediaRead }),
      };
    }
    case 'events':
      return readable(strapi, ability, UID.event) ? {} : null;
    case 'inbox':
      return readable(strapi, ability, UID.contactMessage) ? { leads: readable(strapi, ability, UID.leadFormSubmission) } : null;
    case 'users':
      return readable(strapi, ability, UID.user) ? {} : null;
    case 'media':
      return can(ability, { action: ACTION.mediaRead }) ? {} : null;
    case 'system':
      return can(ability, { action: ACTION.projectSettingsRead }) ? { tokens: can(ability, { action: ACTION.apiTokensRead }) } : null;
    default:
      return null;
  }
}
