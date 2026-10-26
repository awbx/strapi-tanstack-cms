import type { Event, NodeOptions } from "@sentry/node";

export interface CaptureContext {
  tags?: Record<string, string | number | boolean | undefined>;
  extra?: Record<string, unknown>;
  level?: "fatal" | "error" | "warning";
}

export interface RequestContext {
  requestId?: string;
  route?: string;
  method?: string;
  userId?: string;
}

/*
 * SDK v11 replaced sendDefaultPii with per-category collection that defaults to
 * on. Everything that can carry personal data or payloads is turned off here;
 * scrubEvent() is the second line of defence for what remains.
 */
export const DATA_COLLECTION: NonNullable<NodeOptions["dataCollection"]> = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { deny: ["authorization", "cookie", "set-cookie"] }, response: false },
  httpBodies: [],
  urlQueryParams: true,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

const FILTERED = "[Filtered]";
const SENSITIVE_KEY =
  /authorization|cookie|token|passw(?:or)?d|secret|api[-_]?key|session|credential|private[-_]?key|signature/i;
const SENSITIVE_QUERY_PARAM =
  /([?&;][^=&#\s]*(?:token|passw(?:or)?d|secret|api[-_]?key|signature|session|code)[^=&#\s]*=)[^&#\s]*/gi;
const AUTH_SCHEME = /\b(bearer|basic)\s+[\w.~+/-]+=*/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const MAX_DEPTH = 8;

function scrubString(value: string) {
  return value
    .replace(AUTH_SCHEME, `$1 ${FILTERED}`)
    .replace(JWT, FILTERED)
    .replace(SENSITIVE_QUERY_PARAM, `$1${FILTERED}`);
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubString(value);
  if (depth >= MAX_DEPTH || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? FILTERED : scrubValue(item, depth + 1),
    ]),
  );
}

function scrubRecord<T>(record: T): T {
  return record && (scrubValue(record) as T);
}

function dropSensitiveHeaders(headers: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([key]) => !SENSITIVE_KEY.test(key))
      .map(([key, value]) => [key, scrubString(value)]),
  );
}

/*
 * Runs on every outgoing event (beforeSend / beforeSendTransaction). Request
 * bodies and cookies are dropped outright, auth headers removed, and anything
 * key- or value-shaped like a credential redacted. The user is cut down to its
 * id, the only personal data we allow to leave the process.
 */
export function scrubEvent<T extends Event>(event: T): T {
  if (event.request) {
    const { headers, cookies: _cookies, data: _data, ...request } = event.request;
    event.request = {
      ...request,
      url: request.url && scrubString(request.url),
      query_string: scrubRecord(request.query_string),
      headers: headers && dropSensitiveHeaders(headers),
    };
  }
  if (event.user) {
    event.user = event.user.id === undefined ? undefined : { id: event.user.id };
  }
  if (event.message) event.message = scrubString(event.message);
  event.exception?.values?.forEach((exception) => {
    if (exception.value) exception.value = scrubString(exception.value);
  });
  event.breadcrumbs = event.breadcrumbs?.map((breadcrumb) => ({
    ...breadcrumb,
    message: breadcrumb.message && scrubString(breadcrumb.message),
    data: scrubRecord(breadcrumb.data),
  }));
  event.extra = scrubRecord(event.extra);
  event.contexts = scrubRecord(event.contexts);
  event.tags = scrubRecord(event.tags);
  return event;
}

export function withoutIntegrations(names: string[]) {
  return <T extends { name: string }>(defaults: T[]) =>
    defaults.filter((integration) => !names.includes(integration.name));
}

const reported = new WeakSet<object>();

/*
 * The same error object can surface in several places (a query cache handler
 * and the error boundary that renders it, a rejected promise and the global
 * handler). Only the first one to claim it reports it.
 */
export function claimReport(error: unknown) {
  if (typeof error !== "object" || error === null) return true;
  if (reported.has(error)) return false;
  reported.add(error);
  return true;
}
