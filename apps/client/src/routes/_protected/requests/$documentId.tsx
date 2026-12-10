import { createFileRoute } from '@tanstack/react-router'

import { RequestDetail } from '@/features/workflow-example/components/request-detail'
import { loadRequest } from '@/features/workflow-example/loaders'

export const Route = createFileRoute('/_protected/requests/$documentId')({
  loader: async ({ context: { queryClient }, params: { documentId } }) => ({ title: (await loadRequest(queryClient, documentId)).title }),
  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.title ?? 'Request' }, { name: 'robots', content: 'noindex' }] }),
  component: RequestDetailRoute,
})

function RequestDetailRoute() {
  const { documentId } = Route.useParams()
  return <RequestDetail documentId={documentId} />
}
