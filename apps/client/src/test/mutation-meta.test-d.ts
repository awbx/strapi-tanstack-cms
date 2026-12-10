/**
 * `meta.invalidates` takes `$api` query keys only (Register.mutationMeta).
 */
import { mutationOptions } from '@tanstack/react-query'
import { describe, test } from 'vitest'

import { $api } from '@/lib/api'
import { articleQueries } from '@/routes/articles/-queries'

describe('meta.invalidates', () => {
  test('factory keys and $api prefixes are accepted', () => {
    mutationOptions({
      mutationFn: async () => null,
      meta: {
        invalidates: [
          ['get', '/articles'],
          articleQueries.bySlug('a', { locale: 'en', defaultLocale: 'en' }).queryKey,
          $api.queryOptions('get', '/upload/files').queryKey,
        ],
      },
    })
  })

  test('other keys are refused', () => {
    mutationOptions({
      mutationFn: async () => null,
      // @ts-expect-error not an $api key
      meta: { invalidates: [['articles', 'list']] },
    })
    mutationOptions({
      mutationFn: async () => null,
      // @ts-expect-error not a Strapi route
      meta: { invalidates: [['get', '/nope']] },
    })
  })
})
