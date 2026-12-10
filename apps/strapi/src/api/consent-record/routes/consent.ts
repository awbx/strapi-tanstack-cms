/**
 * The only Content API route of consent records: POST /api/consent, no
 * find, update or delete (no core router), so records are read in the admin
 * only. `auth: false` like the contact form: anyone may post, and nothing in
 * Settings > Roles can open or close it by mistake. Answers 404 unless
 * CONSENT_LOG=true.
 */
export default {
  type: 'content-api',
  routes: [
    {
      method: 'POST',
      path: '/consent',
      handler: 'consent-record.record',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
