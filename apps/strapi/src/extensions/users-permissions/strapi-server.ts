/**
 * users-permissions extension: the user gets `phoneNumber` (E.164, unique),
 * set only by the auth-extras phone OTP flows (it is not in
 * `register.allowedFields`). Always present so the schema does not change
 * when FEATURES.auth is switched.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default (plugin: any) => {
  plugin.contentTypes.user.schema.attributes.phoneNumber = {
    type: 'string',
    unique: true,
    configurable: false,
    maxLength: 16,
    regex: '^\\+[1-9]\\d{6,14}$',
  };
  return plugin;
};
