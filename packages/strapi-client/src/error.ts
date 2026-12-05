/** One `ValidationError` issue (`error.details.errors[]`). */
export interface StrapiValidationIssue {
  path: string[];
  message: string;
  name: string;
  value?: unknown;
}

/**
 * Strapi error body: `{ data: null, error: { status, name, message, details } }`.
 * The error type of every `$api` call.
 */
export interface StrapiError {
  data: null;
  error: {
    status: number;
    /** `ValidationError`, `ForbiddenError`, `UnauthorizedError`, `NotFoundError`, `ApplicationError`, … */
    name: string;
    message: string;
    details: { errors?: StrapiValidationIssue[]; [key: string]: unknown };
  };
}

export function isStrapiError(value: unknown): value is StrapiError {
  if (!value || typeof value !== "object") return false;
  const error = (value as { error?: unknown }).error;
  return (
    !!error &&
    typeof error === "object" &&
    typeof (error as { status?: unknown }).status === "number" &&
    typeof (error as { name?: unknown }).name === "string"
  );
}

/**
 * Field issues of a `ValidationError`, keyed by dotted path
 * (for `form.setError(path, { message })`). Empty for other errors.
 */
export function validationIssues(error: unknown): Array<{ path: string; message: string }> {
  if (!isStrapiError(error) || error.error.name !== "ValidationError") return [];
  return (error.error.details.errors ?? []).map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
}
