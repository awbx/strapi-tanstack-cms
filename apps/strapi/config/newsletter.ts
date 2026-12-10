/**
 * The newsletter (src/api/newsletter-subscriber), read as
 * strapi.config.get('newsletter'). Every value has a default; see README
 * "Newsletter" and src/utils/newsletter/config.ts.
 */
import { newsletterConfig } from '../src/utils/newsletter/config';

export default () => newsletterConfig(process.env);
