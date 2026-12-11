/**
 * Every write to a subscriber, wherever it comes from (the routes, the admin,
 * the cron):
 *
 * - the email is stored trimmed and lowercase (it is the unique key);
 * - a status change made without saying otherwise (an editor in the admin)
 *   queues a provider sync;
 * - a deleted subscriber is erased from the provider too (GDPR), for the
 *   admin's delete and bulk delete alike.
 */
const UID = 'api::newsletter-subscriber.newsletter-subscriber';
const SERVICE = 'api::newsletter-subscriber.newsletter-subscriber';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Event = { params: { data?: Record<string, any>; where?: Record<string, any> }; state: Record<string, any> };

async function normalize(event: Event, update: boolean) {
  const data = event.params.data;
  if (!data) return;
  if (typeof data.email === 'string') data.email = data.email.trim().toLowerCase();
  if (typeof data.subscriptionStatus !== 'string' || data.syncPending !== undefined) return;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const strapi = (globalThis as any).strapi;
  if (update) {
    // The admin sends every field on save: only a real change of status syncs.
    const current = await strapi.db.query(UID).findOne({ where: event.params.where, select: ['subscriptionStatus'] });
    if (current?.subscriptionStatus === data.subscriptionStatus) return;
  }
  strapi.service(SERVICE).queueFields(data);
}

async function remember(event: Event) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const strapi = (globalThis as any).strapi;
  event.state.deleted = await strapi.db.query(UID).findMany({ where: event.params.where, select: ['email', 'subscriptionStatus', 'providerId'] });
}

async function eraseFromProvider(event: Event) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = (globalThis as any).strapi.service(SERVICE);
  for (const row of event.state.deleted ?? []) {
    await service.removeFromProvider(row);
    await service.mirrorUser({ ...row, subscriptionStatus: 'unsubscribed' });
  }
}

/** The user with this address gets `newsletter` = wants it (pending or subscribed). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function mirror(event: Event & { result?: any }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (event.result?.email && event.result?.subscriptionStatus) await (globalThis as any).strapi.service(SERVICE).mirrorUser(event.result);
}

export default {
  beforeCreate: (event: Event) => normalize(event, false),
  beforeUpdate: (event: Event) => normalize(event, true),
  afterCreate: mirror,
  afterUpdate: mirror,
  beforeDelete: remember,
  beforeDeleteMany: remember,
  afterDelete: eraseFromProvider,
  afterDeleteMany: eraseFromProvider,
};
