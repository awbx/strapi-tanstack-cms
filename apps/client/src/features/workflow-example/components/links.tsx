/*
 * The example workflow's ways in: a header link and an account page card,
 * rendered only while its switch is on and someone is signed in.
 */
import { WORKFLOW_EXAMPLE_FEATURES } from '@cms/shared'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Plus } from 'lucide-react'

import { SettingsCard } from '@/components/auth/account-sections'
import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth/client'

/** "Requests" in the header, next to "Account". */
export function RequestsLink({ className }: { className?: string }) {
  if (!WORKFLOW_EXAMPLE_FEATURES.enabled) return null
  return <SignedInRequestsLink className={className} />
}

function SignedInRequestsLink({ className }: { className?: string }) {
  // Server-rendered with the page (root beforeLoad), so no flash.
  const { data: session } = authClient.useSession()
  if (!session) return null
  return (
    <Link
      to="/requests"
      className={
        className ??
        'text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring focus-visible:ring-offset-background inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none'
      }
    >
      Requests
    </Link>
  )
}

/** The account page's "Your requests" card. */
export function RequestsAccountCard() {
  if (!WORKFLOW_EXAMPLE_FEATURES.enabled) return null
  return (
    <SettingsCard id="requests" title="Your requests" description="Rooms, equipment and events you asked for, and where each one stands.">
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/requests">
            See your requests
            <ArrowRight aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/requests/new">
            <Plus aria-hidden />
            File a request
          </Link>
        </Button>
      </div>
    </SettingsCard>
  )
}
