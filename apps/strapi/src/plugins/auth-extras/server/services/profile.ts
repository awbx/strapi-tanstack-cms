/**
 * The signed-in user's profile (`PUT /auth/profile`). Only the fields of
 * `profileUpdateSchema` reach the database (the controller parses the body
 * strictly); `profileCompletedAt` is set here, never taken from the client.
 */
import { PROFILE_FIELDS, profileCompleteSchema, type ProfileFields, type ProfileUpdate } from '@cms/strapi-schemas/auth';
import { errors } from '@strapi/utils';

import { USER_UID } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type User = Record<string, any> & { id: number };

/** A 400 in Strapi's format: `details.errors[]` with a `path` per field. */
const fieldError = (path: string, message: string) =>
  new errors.ValidationError(message, { errors: [{ path: [path], message, name: 'ValidationError' }] });

const OPTIONAL_TEXT = ['jobTitle', 'company', 'teamSize'] as const;

/** Trimmed names; `''` in an optional field is stored as null. */
export function normalizeProfile(update: ProfileUpdate) {
  const { complete: _complete, ...fields } = update;
  const data: Record<string, unknown> = { ...fields };
  for (const key of ['firstName', 'lastName', 'username', 'jobTitle', 'company'] as const) {
    if (typeof data[key] === 'string') data[key] = (data[key] as string).trim();
  }
  for (const key of OPTIONAL_TEXT) {
    if (data[key] === '') data[key] = null;
  }
  if (Array.isArray(data.interests)) data.interests = [...new Set(data.interests as string[])];
  return data;
}

/** The profile attributes of a stored user, as the session carries them. */
export function profileOf(user: User): ProfileFields {
  const profile: Record<string, unknown> = {};
  for (const key of PROFILE_FIELDS) {
    const value = user[key];
    profile[key] = value instanceof Date ? value.toISOString() : (value ?? null);
  }
  return profile as ProfileFields;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const users = () => strapi.db.query(USER_UID);

  return {
    /** Updates `userId`'s profile; with `complete`, marks it complete when every required field holds. */
    async update(userId: number, update: ProfileUpdate): Promise<User> {
      const current: User | null = await users().findOne({ where: { id: userId } });
      if (!current) throw new errors.UnauthorizedError('Missing authentication');
      const data = normalizeProfile(update);

      if (typeof data.username === 'string' && data.username.toLowerCase() !== String(current.username).toLowerCase()) {
        // users-permissions needs unique usernames; case-insensitive so "Ada" and "ada" are not two people.
        const taken = await users().findOne({ where: { username: { $eqi: data.username }, id: { $ne: userId } } });
        if (taken) throw fieldError('username', 'This username is taken. Try another one.');
      }

      if (update.complete) {
        const merged = { ...current, ...data };
        const result = profileCompleteSchema.safeParse(merged);
        if (!result.success) {
          throw new errors.ValidationError('Complete the required fields first', {
            errors: result.error.issues.map((issue) => ({ path: issue.path, message: issue.message, name: 'ValidationError' })),
          });
        }
        if (!current.profileCompletedAt) data.profileCompletedAt = new Date();
      }

      if (Object.keys(data).length === 0) return current;
      const updated: User = await users().update({ where: { id: userId }, data });

      // The newsletter switch goes through the newsletter's own rules (double
      // opt-in unless the address is confirmed), which keep the field in step.
      if (typeof data.newsletter === 'boolean' && data.newsletter !== Boolean(current.newsletter)) {
        const newsletter = strapi.service('api::newsletter-subscriber.newsletter-subscriber');
        if (newsletter) {
          const kept = await newsletter.setUserPreference(updated, data.newsletter);
          if (kept !== data.newsletter) return users().update({ where: { id: userId }, data: { newsletter: kept } });
          return users().findOne({ where: { id: userId } });
        }
      }
      return updated;
    },
  };
};
