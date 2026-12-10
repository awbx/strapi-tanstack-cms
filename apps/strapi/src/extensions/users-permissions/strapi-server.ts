/**
 * users-permissions extension. Always present, so the schema does not change
 * when FEATURES.auth is switched:
 *
 * - `phoneNumber` (E.164, unique), set only by the auth-extras phone OTP flows
 *   (it is not in `register.allowedFields`).
 * - The profile (`@cms/strapi-schemas/auth` profile schemas), set only by the
 *   user through auth-extras' `PUT /auth/profile`; `profileCompletedAt` only
 *   by the server. Private: `/users/me`, sign-in answers and any relation to
 *   a user leave them out; auth-extras' `/auth/me` adds them for the user.
 */
import { PROFILE_LANGUAGES, TEAM_SIZES } from '@cms/strapi-schemas/auth';

const profileAttributes = {
  firstName: { type: 'string', maxLength: 60, private: true, configurable: false },
  lastName: { type: 'string', maxLength: 60, private: true, configurable: false },
  jobTitle: { type: 'string', maxLength: 100, private: true, configurable: false },
  company: { type: 'string', maxLength: 100, private: true, configurable: false },
  teamSize: { type: 'enumeration', enum: [...TEAM_SIZES], private: true, configurable: false },
  language: { type: 'enumeration', enum: [...PROFILE_LANGUAGES], private: true, configurable: false },
  newsletter: { type: 'boolean', default: false, private: true, configurable: false },
  /** Category slugs (`PROFILE_INTERESTS`), checked by `PUT /auth/profile`. */
  interests: { type: 'json', private: true, configurable: false },
  profileCompletedAt: { type: 'datetime', private: true, configurable: false },
} as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default (plugin: any) => {
  const { attributes } = plugin.contentTypes.user.schema;
  attributes.phoneNumber = {
    type: 'string',
    unique: true,
    configurable: false,
    maxLength: 16,
    regex: '^\\+[1-9]\\d{6,14}$',
  };
  Object.assign(attributes, profileAttributes);
  return plugin;
};
