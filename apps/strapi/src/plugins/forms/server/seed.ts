/**
 * Seeds the example forms (./examples.ts) through the plugin's services, a
 * published version each. Idempotent: a slug that exists is left alone, so
 * an editor's changes are never overwritten.
 *
 * The examples' destinations go through the same checks as the admin's:
 * staff addresses that are not admin users who may read submissions (on a
 * fresh install there is none yet) are left out, and confirmation emails
 * stay off without Turnstile (unless FORMS_CONFIRMATION_WITHOUT_CAPTCHA).
 */
import { PLUGIN_ID } from '../shared/constants';
import type { NotificationSettings } from './rules';
import { EXAMPLE_FORMS } from './examples';
import type { FormsConfig } from './config';
import type { Strapi } from './utils';

async function allowedNotifications(strapi: Strapi, notifications: NotificationSettings | undefined): Promise<NotificationSettings | null> {
  if (!notifications) return null;
  const readers = new Set<string>(
    (await strapi.plugin(PLUGIN_ID).service('forms').readers({ allowedRoles: null })).map((user: { email: string }) => user.email.toLowerCase()),
  );
  const config = strapi.config.get(`plugin::${PLUGIN_ID}`) as FormsConfig;
  const captcha = Boolean((strapi.config.get('contact') as { turnstileSecret?: string } | undefined)?.turnstileSecret);
  const staff = (notifications.staff ?? []).map((route) => ({ ...route, to: (route.to ?? []).filter((address) => readers.has(address.toLowerCase())) })).filter((route) => route.to.length);
  const confirmation = notifications.confirmation && { ...notifications.confirmation, enabled: Boolean(notifications.confirmation.enabled) && (captcha || !config.confirmations.requireCaptcha) };
  return { staff, ...(confirmation && { confirmation }) };
}

/** Creates and publishes the examples whose slug is free. */
export async function seedExampleForms(strapi: Strapi) {
  const forms = strapi.plugin(PLUGIN_ID).service('forms');
  let created = 0;
  for (const example of EXAMPLE_FORMS) {
    if (await forms.findBySlug(example.slug)) continue;
    const { definition: _definition, ...settings } = JSON.parse(JSON.stringify(example)) as typeof example & { notifications?: NotificationSettings };
    const notifications = await allowedNotifications(strapi, settings.notifications);
    const form = await forms.create({ ...settings, notifications, definition: example.definition() });
    await forms.publish(form);
    created += 1;
  }
  if (created) strapi.log.info(`[forms] ${created} example form(s) seeded`);
  return created;
}
