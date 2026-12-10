import { errors } from '@strapi/utils';

export const PLUGIN = 'workflow-example';
export const USER_UID = 'plugin::users-permissions.user';
export const ROLE_UID = 'plugin::users-permissions.role';
export const PERMISSION_UID = 'plugin::users-permissions.permission';

/** Admin RBAC actions (Settings > Roles): `plugin::workflow-example.read` / `.review`. */
export const ADMIN_ACTIONS = {
  read: `plugin::${PLUGIN}.read`,
  review: `plugin::${PLUGIN}.review`,
} as const;

export interface WorkflowExampleConfig {
  /** Milliseconds between two checks for changes made by other replicas (SSE fallback). */
  pollInterval: number;
  /** Milliseconds between two SSE heartbeat comments. */
  heartbeatInterval: number;
  /** Seed sites, locations and equipment when their tables are empty. */
  seed: boolean;
}

export const getConfig = (): WorkflowExampleConfig => strapi.config.get(`plugin::${PLUGIN}`) as WorkflowExampleConfig;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getService = (name: string): any => strapi.plugin(PLUGIN).service(name);

export interface FieldError {
  path: Array<string | number>;
  message: string;
}

/**
 * 400 like Strapi's own validators: `details.errors[]` with `path` relative to
 * `data`, one (the first) message per field.
 */
export const fieldErrors = (issues: ReadonlyArray<FieldError>, message = 'Invalid request') => {
  const seen = new Set<string>();
  const unique = issues.filter((issue) => {
    const key = issue.path.join('.');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return new errors.ValidationError(message, {
    errors: unique.map((issue) => ({ path: issue.path.map(String), message: issue.message, name: 'ValidationError' })),
  });
};

/** zod parse of `{ data }`, issues reported relative to `data`. */
export const parseData = <T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: { data: T }; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } } },
  body: unknown,
): T => {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw fieldErrors(
      (result.error?.issues ?? []).map((issue) => ({
        path: (issue.path[0] === 'data' ? issue.path.slice(1) : issue.path).map((p) => (typeof p === 'number' ? p : String(p))),
        message: issue.message,
      })),
    );
  }
  return result.data!.data;
};

/** 400 with `details.code`, for a refused action (not a field problem). */
export const refused = (code: 'not_editable' | 'invalid_transition' | 'note_required' | 'conflict', message: string) =>
  new errors.ApplicationError(message, { code });
