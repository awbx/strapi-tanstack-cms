import { Asset, useRouter, useTags } from '@tanstack/react-router'
import { createElement } from 'react'

import { metaPropertyName, withSiteName } from '@/lib/utils/meta'
import { themeMeta } from '@/lib/theme/meta'
import { THEME_SCRIPT } from '@/lib/theme/theme'

type Tag = ReturnType<typeof useTags>[number]

/**
 * The router's HeadContent, with the site's name added to the page title
 * (`Sign in | Acme`) in one place: routes set their own title only. Meta
 * properties that repeat (`og:locale:alternate~1`, lib/utils/meta
 * `repeatedMeta`) get their real name back.
 *
 * First, the theme metas and script (lib/theme/theme.ts): inline and blocking, it puts
 * the visitor's theme on <html> before anything is painted. React renders it
 * on the server and keeps it as is when hydrating (an inline script does not
 * run again).
 */
export function SiteHeadContent({ siteName }: { siteName: string }) {
  const tags = useTags()
  const nonce = useRouter().options.ssr?.nonce
  return (
    <>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} suppressHydrationWarning />
      {themeMeta().map((meta) => (
        // The store rewrites theme-color's content after hydration (an explicit choice).
        <meta key={`${meta.name}${meta.media ?? ''}`} {...meta} suppressHydrationWarning />
      ))}
      {tags.map((tag) => {
        const named = withRealNames(tag, siteName)
        return createElement(Asset, { ...named, key: `tsr-meta-${JSON.stringify(tag)}`, nonce })
      })}
    </>
  )
}

function withRealNames(tag: Tag, siteName: string): Tag {
  if (tag.tag === 'title') return { ...tag, children: withSiteName(String(tag.children ?? ''), siteName) }
  const property = tag.tag === 'meta' ? tag.attrs?.property : undefined
  if (typeof property === 'string') return { ...tag, attrs: { ...tag.attrs, property: metaPropertyName(property) } }
  return tag
}
