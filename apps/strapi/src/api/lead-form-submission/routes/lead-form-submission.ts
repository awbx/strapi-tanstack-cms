/**
 * The only Content API route of lead form submissions: no core router (no
 * find, findOne, update or delete; no `create` either, which let anyone set
 * the inbox status), so submissions are read in the admin only.
 *
 * `auth: false` like the contact form: anyone may post, and no
 * users-permissions grant is involved. The body is limited before parsing
 * (global::contact-body-limit).
 */
import { leadFormRequestSchema, leadFormResponseSchema } from '@cms/strapi-schemas/contact';

export default {
  type: 'content-api',
  routes: [
    {
      method: 'POST',
      path: '/lead-form-submissions',
      handler: 'lead-form-submission.submit',
      config: { auth: false, policies: [], middlewares: [] },
      request: { body: { 'application/json': leadFormRequestSchema } },
      response: leadFormResponseSchema,
    },
  ],
};
