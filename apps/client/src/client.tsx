import { StartClient } from '@tanstack/react-start/client'
import { StrictMode, startTransition } from 'react'
import { hydrateRoot } from 'react-dom/client'

import { shouldReport } from '@/lib/error-tracking'
import { initErrorTracking } from '@/lib/error-tracking/client'

// The DSN comes from /app-config, loaded by the document before this entry.
initErrorTracking({ shouldReport })

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
  )
})
