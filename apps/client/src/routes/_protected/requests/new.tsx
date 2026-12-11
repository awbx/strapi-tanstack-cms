import { createFileRoute, redirect } from '@tanstack/react-router'

import { NewRequestPage, requestFormSearch } from '@/features/workflow-example/components/request-form-page'
import { loadFormOptions, loadRequest } from '@/features/workflow-example/loaders'
import { isEditable } from '@/features/workflow-example/status'
import { searchValidator } from '@/lib/search'
import { translatorOf } from '@/lib/i18n/translate'

const validate = searchValidator(requestFormSearch)

export const Route = createFileRoute('/_protected/requests/new')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  loaderDeps: ({ search }) => ({ id: search.id ?? null }),
  // The draft (`?id=`) and the selects' options, server-rendered with the form.
  loader: async ({ context: { queryClient }, deps: { id } }) => {
    const [request] = await Promise.all([id ? loadRequest(queryClient, id) : null, loadFormOptions(queryClient)])
    // Submitted already: its page, not the form.
    if (request && !isEditable(request)) throw redirect({ to: '/requests/$documentId', params: { documentId: request.documentId } })
  },
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('requests.meta.new') }, { name: 'robots', content: 'noindex' }] }),
  component: NewRequestRoute,
})

function NewRequestRoute() {
  const { id, step } = Route.useSearch()
  const { user } = Route.useRouteContext()
  return <NewRequestPage id={id ?? null} step={step ?? null} user={user} />
}
