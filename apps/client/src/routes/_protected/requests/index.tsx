import { createFileRoute } from '@tanstack/react-router'

import { RequestList, requestListSearch } from '@/features/workflow-example/components/request-list'
import { requestQueries } from '@/features/workflow-example/queries'
import { searchValidator } from '@/lib/search'
import { translatorOf } from '@/lib/i18n/translate'

const validate = searchValidator(requestListSearch)

export const Route = createFileRoute('/_protected/requests/')({
  validateSearch: (search: Record<string, unknown>) => validate(search),
  // Filtering is client-side: one list, server-rendered.
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(requestQueries.list()),
  head: ({ match }) => ({ meta: [{ title: translatorOf(match.context)('requests.meta.list') }, { name: 'robots', content: 'noindex' }] }),
  component: RequestList,
})
