import { createRouter } from '@tanstack/react-router'

import { RouteError } from './components/status/route-error'

// Import the generated route tree
import { routeTree } from './routeTree.gen'

// Create a new router instance
export const getRouter = () => {
  const router = createRouter({
    routeTree,
    context: {},

    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Reports what a route's loader or render throws (GlitchTip).
    defaultErrorComponent: RouteError,
  })

  return router
}
