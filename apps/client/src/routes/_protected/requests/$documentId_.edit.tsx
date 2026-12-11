import { createFileRoute, redirect } from '@tanstack/react-router'

import { EditRequestPage, requestFormSearch } from '@/features/workflow-example/components/request-form-page'
import { loadFormOptions, loadRequest } from '@/features/workflow-example/loaders'
import { isEditable } from '@/features/workflow-example/status'
import { searchValidator } from '@/lib/search'
import { translatorOf } from '@/lib/i18n/translate'

const validate = searchValidator(requestFormSearch)

/** Editing a request staff sent back (`/requests/:id/edit`), not nested in the detail page. */
export const Route = createFileRoute('/_protected/requests/$documentId_/edit')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loader: async ({ context: { queryClient }, params: { documentId } }) => {
    const [request] = await Promise.all([loadRequest(queryClient, documentId), loadFormOptions(queryClient)])
    if (!isEditable(request)) throw redirect({ to: '/requests/$documentId', params: { documentId } })
    if (request.status === 'draft') throw redirect({ to: '/requests/new', search: { id: documentId } })
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('requests.meta.edit') }, { name: 'robots', content: 'noindex' }] }),
  component: EditRequestRoute,
})

function EditRequestRoute() {
  const { documentId } = Route.useParams()
  const { step } = Route.useSearch()
  return <EditRequestPage documentId={documentId} step={step ?? null} />
}
