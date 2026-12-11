/**
 * The newsletter's Content API routes. No core router: subscribers are read
 * in the admin only (and exported there as CSV).
 *
 * `auth: false` like the contact form: anyone may sign up, a signed-in
 * visitor posts the same way and a stale token cannot turn a sign-up or an
 * unsubscribe into a 401. No users-permissions grant is involved, so nothing
 * in Settings > Roles can open or close them by mistake.
 *
 * Off (no routes) when FEATURES.newsletter is off (`CMS_FEATURES_NEWSLETTER=0`).
 */
import { NEWSLETTER_FEATURES } from '@cms/shared';
import {
  newsletterConfirmRequestSchema,
  newsletterConfirmResponseSchema,
  newsletterSubscribeRequestSchema,
  newsletterSubscribeResponseSchema,
  newsletterTokenQueryParams,
  newsletterUnsubscribeCheckResponseSchema,
  newsletterUnsubscribeQueryParams,
  newsletterUnsubscribeRequestSchema,
  newsletterUnsubscribeResponseSchema,
} from '@cms/strapi-schemas/newsletter';

const open = { auth: false, policies: [], middlewares: [] } as const;

export default {
  type: 'content-api',
  routes: NEWSLETTER_FEATURES.enabled
    ? [
        {
          method: 'POST',
          path: '/newsletter/subscribe',
          handler: 'newsletter-subscriber.subscribe',
          config: open,
          request: { body: { 'application/json': newsletterSubscribeRequestSchema } },
          response: newsletterSubscribeResponseSchema,
        },
        {
          // A POST from the site's confirm page (its button): opening the
          // emailed link, as mail scanners do, confirms nothing.
          method: 'POST',
          path: '/newsletter/confirm',
          handler: 'newsletter-subscriber.confirm',
          config: open,
          request: { body: { 'application/json': newsletterConfirmRequestSchema } },
          response: newsletterConfirmResponseSchema,
        },
        {
          method: 'GET',
          path: '/newsletter/unsubscribe',
          handler: 'newsletter-subscriber.checkUnsubscribe',
          config: open,
          request: { query: newsletterTokenQueryParams },
          response: newsletterUnsubscribeCheckResponseSchema,
        },
        {
          method: 'POST',
          path: '/newsletter/unsubscribe',
          handler: 'newsletter-subscriber.unsubscribe',
          config: open,
          request: {
            query: newsletterUnsubscribeQueryParams,
            body: {
              'application/json': newsletterUnsubscribeRequestSchema,
              'application/x-www-form-urlencoded': newsletterUnsubscribeRequestSchema,
            },
          },
          response: newsletterUnsubscribeResponseSchema,
        },
        {
          method: 'POST',
          path: '/newsletter/webhooks/:provider',
          handler: 'newsletter-subscriber.webhook',
          config: open,
        },
        {
          // Mailchimp checks a webhook URL with a GET before using it.
          method: 'GET',
          path: '/newsletter/webhooks/:provider',
          handler: 'newsletter-subscriber.webhook',
          config: open,
        },
      ]
    : [],
};
