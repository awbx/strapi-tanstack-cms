/**
 * Seeds the example forms (./examples.ts) through the plugin's services, a
 * published version each. Idempotent: a slug that exists is left alone, so
 * an editor's changes are never overwritten.
 */
import { PLUGIN_ID } from '../shared/constants';
import { EXAMPLE_FORMS } from './examples';
import type { Strapi } from './utils';

/** Creates and publishes the examples whose slug is free. */
export async function seedExampleForms(strapi: Strapi) {
  const forms = strapi.plugin(PLUGIN_ID).service('forms');
  let created = 0;
  for (const example of EXAMPLE_FORMS) {
    if (await forms.findBySlug(example.slug)) continue;
    const { definition, ...settings } = example;
    const form = await forms.create({ ...JSON.parse(JSON.stringify(settings)), definition: definition() });
    await forms.publish(form);
    created += 1;
  }
  if (created) strapi.log.info(`[forms] ${created} example form(s) seeded`);
  return created;
}
