import * as Sentry from '@sentry/node'

import { type CaptureContext, claimReport, DATA_COLLECTION, scrubEvent, withoutIntegrations } from './common'

/*
 * The SSR server's SDK (Node). Never imported by browser code: the server entry
 * (instrument.server.ts, server.ts) and server-only middleware load it.
 *
 * the platform gives the pod SENTRY_DSN and SENTRY_ENVIRONMENT (its Secret
 * glitchtip); the image carries APP_VERSION (CI's commit). Without a DSN it
 * stays off.
 */
const REPLACED_INTEGRATIONS = ['OnUncaughtException', 'OnUnhandledRejection', 'ProcessSession']

type Env = Record<string, string | undefined>

export function initErrorTracking(env: Env = process.env) {
  if (Sentry.isInitialized()) return true
  if (!env.SENTRY_DSN) return false

  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV,
    release: env.APP_VERSION || undefined,
    serverName: env.POD_NAME || undefined,
    dataCollection: DATA_COLLECTION,
    integrations: withoutIntegrations(REPLACED_INTEGRATIONS),
    beforeSend: scrubEvent,
    initialScope: {
      tags: { service: 'client', runtime: 'ssr', namespace: env.POD_NAMESPACE, pod: env.POD_NAME },
    },
  })
  // Nitro keeps serving after these; they only report, with the event id logged.
  process.on('unhandledRejection', (reason) => {
    reportServerError(reason, { mechanism: 'unhandledRejection' }, 'unhandled rejection')
  })
  process.on('uncaughtException', (error) => {
    reportServerError(error, { mechanism: 'uncaughtException' }, 'uncaught exception')
  })
  process.once('SIGTERM', () => {
    void Sentry.close(2000)
  })
  return true
}

export function captureError(error: unknown, context: CaptureContext = {}) {
  if (!Sentry.isInitialized() || !claimReport(error)) return undefined
  return Sentry.captureException(error, context)
}

/**
 * Reports a server-side failure and logs it as one JSON line with its event id
 * (sentry_event_id: Grafana links the line to the GlitchTip issue).
 */
export function reportServerError(
  error: unknown,
  tags: CaptureContext['tags'] = {},
  msg = 'request failed',
  fields: Record<string, unknown> = {},
) {
  const eventId = captureError(error, { tags })
  console.error(
    JSON.stringify({
      level: 'error',
      time: new Date().toISOString(),
      msg,
      ...fields,
      err: error instanceof Error ? { type: error.name, message: error.message, stack: error.stack } : String(error),
      sentry_event_id: eventId,
    }),
  )
  return eventId
}
