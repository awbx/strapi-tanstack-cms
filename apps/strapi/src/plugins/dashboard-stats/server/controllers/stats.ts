/**
 * `GET /dashboard-stats/<widget>`: the widget's numbers for the signed-in
 * admin, limited to what their roles let them read (403 when nothing).
 */
import type { StatsWidgetId } from '../../shared/widgets';
import { scopeFor } from '../access';
import type { Strapi } from '../sql';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Context = any;

export default ({ strapi }: { strapi: Strapi }) => {
  const plugin = () => strapi.plugin('dashboard-stats');

  const serve = (widget: StatsWidgetId) => async (ctx: Context) => {
    const scope = scopeFor(strapi, ctx.state.userAbility, widget);
    if (!scope) return ctx.forbidden(`No read access to the data of the ${widget} widget`);
    const stats = plugin().service('stats');
    const ttl = Number(plugin().config('cacheTtl')) || 0;
    const key = `${widget}:${JSON.stringify(scope)}`;
    const data = await plugin().service('cache').get(key, ttl, () => stats[widget](scope));
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { data };
  };

  return {
    content: serve('content'),
    activity: serve('activity'),
    events: serve('events'),
    inbox: serve('inbox'),
    users: serve('users'),
    media: serve('media'),
    health: serve('health'),
    system: serve('system'),
  };
};
