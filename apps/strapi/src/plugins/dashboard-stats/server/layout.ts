/**
 * The default homepage layout. Strapi keeps one layout per admin user (core
 * store, `homepage-layout:<id>`) once they move, resize, add or remove a
 * widget; until then the admin lays every visible widget out in halves.
 * This answers that "nothing saved" case with DEFAULT_LAYOUT instead: the
 * widgets this user may see, in order, sized and packed into full rows.
 * A saved layout is returned untouched.
 */
import { DEFAULT_LAYOUT, packRows } from '../shared/widgets';
import { can, type Ability } from './access';
import type { Strapi } from './sql';

export async function defaultLayoutFor(strapi: Strapi, ability: Ability) {
  const visible = DEFAULT_LAYOUT.filter(
    (entry) => entry.permissions.every((p) => can(ability, p)) && (!entry.anyOf || entry.anyOf.some((p) => can(ability, p))),
  );
  if (!visible.length) return null;
  const widths = packRows(visible.map((entry) => entry.width));
  return {
    version: 1,
    widgets: visible.map((entry, i) => ({ uid: entry.uid, width: widths[i] })),
    updatedAt: new Date().toISOString(),
  };
}

export function installDefaultLayout(strapi: Strapi) {
  const homepage = strapi.service('admin::homepage');
  if (!homepage?.getHomepageLayout) {
    strapi.log.warn('[dashboard-stats] admin::homepage service not found: default layout not installed');
    return;
  }
  const getSaved = homepage.getHomepageLayout.bind(homepage);
  homepage.getHomepageLayout = async (userId: number) => {
    const saved = await getSaved(userId);
    if (saved || !userId) return saved;
    const user = await strapi.db.query('admin::user').findOne({ where: { id: userId }, populate: ['roles'] });
    if (!user) return saved;
    const ability = await strapi.service('admin::permission').engine.generateUserAbility(user);
    return defaultLayoutFor(strapi, ability);
  };
}
