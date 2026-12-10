import { Asset, useRouter, useTags } from '@tanstack/react-router'
import { createElement } from 'react'

import { withSiteName } from '@/lib/utils/meta'

/**
 * The router's HeadContent, with the site's name added to the page title
 * (`Sign in | Acme`) in one place: routes set their own title only.
 */
export function SiteHeadContent({ siteName }: { siteName: string }) {
  const tags = useTags()
  const nonce = useRouter().options.ssr?.nonce
  return (
    <>
      {tags.map((tag) => {
        const named = tag.tag === 'title' ? { ...tag, children: withSiteName(String(tag.children ?? ''), siteName) } : tag
        return createElement(Asset, { ...named, key: `tsr-meta-${JSON.stringify(named)}`, nonce })
      })}
    </>
  )
}
