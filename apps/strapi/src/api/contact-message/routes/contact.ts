/**
 * The only Content API route of contact messages: no find, findOne, update or
 * delete (no core router), so messages are read in the admin only.
 *
 * `auth: false`: anyone may post, signed in or not, and a stale or invalid
 * token cannot turn a message into a 401. No users-permissions grant is
 * involved, so nothing in Settings > Roles can open or close it by mistake.
 * The request body is limited before parsing (global::contact-body-limit).
 */
import { contactRequestSchema, contactResponseSchema } from '@cms/strapi-schemas/contact';

export default {
  type: 'content-api',
  routes: [
    {
      method: 'POST',
      path: '/contact',
      handler: 'contact-message.submit',
      config: { auth: false, policies: [], middlewares: [] },
      request: { body: { 'application/json': contactRequestSchema } },
      response: contactResponseSchema,
    },
  ],
};
