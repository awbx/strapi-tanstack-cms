import { captureWith } from '@/lib/error-tracking'
import { captureError, initErrorTracking } from '@/lib/error-tracking/server'

/*
 * Imported first by the server entry. What the router reports while rendering
 * on the server goes to the server SDK.
 */
initErrorTracking()
captureWith(captureError)
