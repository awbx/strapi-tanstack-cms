/**
 * The consent log (POST /api/consent, src/api/consent-record), off unless
 * CONSENT_LOG=true. Read as strapi.config.get('consent'). See README
 * "Cookie consent and analytics".
 */
import { consentLogConfig } from '../src/utils/consent-log';

export default () => consentLogConfig(process.env);
