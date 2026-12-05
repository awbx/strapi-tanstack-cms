import { AUTH_ERROR_CODES, type AuthErrorCode } from "@cms/strapi-schemas/auth";

import { isStrapiError } from "../error";
import type { AuthResult, StrapiAuthError } from "./types";

const CODES = new Set<string>(Object.values(AUTH_ERROR_CODES));

/** The auth-extras code of an error (`details.code`), when it has a known one. */
export function authErrorCode(error: unknown): AuthErrorCode | undefined {
  if (!isStrapiError(error)) return undefined;
  const code = error.error.details?.code;
  return typeof code === "string" && CODES.has(code) ? (code as AuthErrorCode) : undefined;
}

export function strapiAuthError(
  status: number,
  name: string,
  message: string,
  details: StrapiAuthError["error"]["details"] = {},
): StrapiAuthError {
  return { data: null, error: { status, name, message, details } };
}

interface Issue {
  path: PropertyKey[];
  message: string;
}

/** zod issues as a Strapi `ValidationError`, so forms map them the same way as Strapi's. */
export function validationError(issues: readonly Issue[]): StrapiAuthError {
  const errors = issues.map((issue) => ({
    path: issue.path.map(String),
    message: issue.message,
    name: "ValidationError",
  }));
  const message = errors.length === 1 ? errors[0]!.message : `${errors.length} errors occurred`;
  return strapiAuthError(400, "ValidationError", message, { errors });
}

/** Any thrown or returned failure as a `StrapiAuthError` (network errors included). */
export function toAuthError(error: unknown, status = 500): StrapiAuthError {
  if (isStrapiError(error)) {
    // Keep only known codes: the type promises an AuthErrorCode.
    const code = authErrorCode(error);
    const { code: _drop, ...details } = error.error.details ?? {};
    void _drop;
    return strapiAuthError(error.error.status, error.error.name, error.error.message, code ? { ...details, code } : details);
  }
  const message = error instanceof Error ? error.message : "Something went wrong";
  return strapiAuthError(status, "ApplicationError", message);
}

export const ok = <T>(data: T): AuthResult<T> => ({ data, error: null });
export const fail = <T = never>(error: unknown, status?: number): AuthResult<T> => ({
  data: null,
  error: toAuthError(error, status),
});
