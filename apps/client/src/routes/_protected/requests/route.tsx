import { createFileRoute, Outlet } from '@tanstack/react-router'

import { WORKFLOW_EXAMPLE_FEATURES } from '@cms/shared'
import { requireFeature } from '@/lib/auth/features'

/** The example workflow (src/features/workflow-example): not found while its switch is off. */
export const Route = createFileRoute('/_protected/requests')({
  beforeLoad: () => requireFeature(WORKFLOW_EXAMPLE_FEATURES.enabled),
  component: Outlet,
})
