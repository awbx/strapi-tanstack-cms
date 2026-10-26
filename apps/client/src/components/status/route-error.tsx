import { ErrorComponent, type ErrorComponentProps } from '@tanstack/react-router'
import { useEffect } from 'react'

import { reportError } from '@/lib/error-tracking'

/*
 * Reports from an effect, so once per error, in the browser: an error thrown
 * while rendering on the server is dehydrated and reaches this boundary again
 * after hydration.
 */
export function RouteError(props: ErrorComponentProps) {
  useEffect(() => {
    reportError(props.error, { mechanism: 'error-boundary' })
  }, [props.error])
  return <ErrorComponent {...props} />
}
