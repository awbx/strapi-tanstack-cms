import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { requestEventsUrl, requestQueries, type RequestResponse, REQUESTS_KEY } from '../queries'
import { useT } from '@/lib/i18n/use-t'

import { statusLabel } from '../status'
import type { Comment, RequestStatus } from '@cms/strapi-schemas/workflow-example'
import { type EventSourceState, useEventSource } from './use-event-source'

interface StatusEvent {
  status: RequestStatus
  lastNote?: string | null
  updatedAt?: string
}

function isStatusEvent(data: unknown): data is StatusEvent {
  return typeof data === 'object' && data !== null && typeof (data as StatusEvent).status === 'string'
}

function isComment(data: unknown): data is Comment {
  return typeof data === 'object' && data !== null && typeof (data as Comment).body === 'string'
}

/**
 * Keeps a request's cached detail current from its event stream: a status
 * message patches the cache at once (then refetches for the history and
 * reviewer), a comment is appended. Returns the connection state, for a
 * refetch-on-focus fallback, and a sentence for an `aria-live` region.
 */
export function useRequestLive(documentId: string, { enabled = true, EventSourceImpl }: { enabled?: boolean; EventSourceImpl?: typeof EventSource } = {}) {
  const queryClient = useQueryClient()
  const [announcement, setAnnouncement] = useState('')
  const t = useT()
  const { queryKey } = requestQueries.detail(documentId)

  const connection: EventSourceState = useEventSource(enabled ? requestEventsUrl(documentId) : null, {
    EventSourceImpl,
    events: {
      status: (data) => {
        if (!isStatusEvent(data)) return
        const previous = queryClient.getQueryData<RequestResponse>(queryKey)?.data
        if (previous && previous.status === data.status && previous.lastNote === (data.lastNote ?? previous.lastNote)) return
        queryClient.setQueryData<RequestResponse>(queryKey, (old) =>
          old ? { ...old, data: { ...old.data, status: data.status, lastNote: data.lastNote ?? null, updatedAt: data.updatedAt ?? old.data.updatedAt } } : old,
        )
        if (previous && previous.status !== data.status) {
          setAnnouncement(t('requests.detail.statusChanged', { status: statusLabel(t, data.status) }))
        }
        // The history entry and reviewer come with a refetch; the list's badge too.
        void queryClient.invalidateQueries({ queryKey })
        void queryClient.invalidateQueries({ queryKey: REQUESTS_KEY })
      },
      comment: (data) => {
        if (isComment(data)) {
          queryClient.setQueryData<RequestResponse>(queryKey, (old) => {
            if (!old) return old
            const comments = old.data.comments
            if (comments.some((comment) => comment.documentId === data.documentId)) return old
            return { ...old, data: { ...old.data, comments: [...comments, data] } }
          })
          if (data.authorType === 'staff') setAnnouncement(t('requests.detail.newStaffComment'))
        } else {
          void queryClient.invalidateQueries({ queryKey })
        }
      },
    },
  })

  return { connection, announcement }
}
