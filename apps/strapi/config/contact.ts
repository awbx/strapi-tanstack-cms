/**
 * The contact form (POST /api/contact, src/api/contact-message). Read as
 * strapi.config.get('contact'); every value has a default, so the form works
 * with no variable set (and sends no email until CONTACT_TO_EMAIL is set).
 * See README "Contact form".
 */
import { contactConfig } from '../src/utils/contact';

export default () => contactConfig(process.env);
