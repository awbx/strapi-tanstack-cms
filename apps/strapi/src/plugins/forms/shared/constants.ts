/**
 * What the plugin's server and admin share. No imports: the admin bundles it.
 */
export const PLUGIN_ID = 'forms';

export const FORM_UID = 'plugin::forms.form';
export const VERSION_UID = 'plugin::forms.form-version';
export const SUBMISSION_UID = 'plugin::forms.form-submission';
export const FILE_UID = 'plugin::forms.form-file';
export const DELIVERY_UID = 'plugin::forms.webhook-delivery';
export const START_UID = 'plugin::forms.form-start';
export const THROTTLE_UID = 'plugin::forms.form-throttle';

/**
 * Admin permissions (Settings > Administration panel > Roles > Plugins >
 * Forms). A form can further restrict itself to some roles (`allowedRoles`):
 * then only those roles (and super admins) see it and its submissions.
 */
export const ACTIONS = {
  /**
   * Create, edit, publish, duplicate and delete forms. Changing where
   * submissions go (staff notifications, webhooks) also needs `read`: a
   * role must not route answers it may not read to itself.
   */
  manage: `plugin::${PLUGIN_ID}.forms.manage`,
  /** List and read submissions and download their files. */
  read: `plugin::${PLUGIN_ID}.submissions.read`,
  /** Change a submission's status, notes and assignee. */
  update: `plugin::${PLUGIN_ID}.submissions.manage`,
  /** Export submissions (CSV, XLSX). */
  export: `plugin::${PLUGIN_ID}.submissions.export`,
  /** Delete submissions. */
  delete: `plugin::${PLUGIN_ID}.submissions.delete`,
} as const;

export const FORM_STATUSES = ['draft', 'published', 'closed'] as const;
export type FormStatus = (typeof FORM_STATUSES)[number];

/** `pending_payment` is reserved for paid forms (not in v1). `spam`: caught by the spam checks, never notified. */
export const SUBMISSION_STATUSES = ['new', 'read', 'archived', 'spam', 'pending_payment'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const DUPLICATE_MODES = ['none', 'user', 'email'] as const;
export type DuplicateMode = (typeof DUPLICATE_MODES)[number];
