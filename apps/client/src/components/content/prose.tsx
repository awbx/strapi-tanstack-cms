import { Markdown } from '@/components/sections/rich-text'

/*
 * Long-form type for CMS rich text (the typography plugin isn't installed,
 * so the rhythm is set here): a readable measure, display-face headings,
 * links in the brand colour, quotes, lists, figures and code.
 */
const proseClasses = [
  'max-w-prose text-pretty text-lg leading-[1.75] text-foreground/90',
  // :where() keeps the default gap weaker than the headings' own margins.
  '[&>:where(*+*)]:mt-6',
  '[&_h2]:mt-14 [&_h2]:font-display [&_h2]:text-3xl [&_h2]:leading-tight [&_h2]:font-semibold [&_h2]:text-foreground',
  '[&_h3]:mt-10 [&_h3]:font-display [&_h3]:text-2xl [&_h3]:leading-snug [&_h3]:font-semibold [&_h3]:text-foreground',
  '[&_h4]:mt-8 [&_h4]:font-semibold [&_h4]:text-foreground',
  '[&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:decoration-primary/40 [&_a]:underline-offset-4 hover:[&_a]:decoration-primary',
  '[&_strong]:font-semibold [&_strong]:text-foreground',
  '[&_ul]:list-disc [&_ol]:list-decimal [&_ul]:space-y-2 [&_ol]:space-y-2 [&_ul]:pl-6 [&_ol]:pl-6 [&_li]:pl-1 [&_li::marker]:text-primary',
  '[&_blockquote]:my-10 [&_blockquote]:border-l-2 [&_blockquote]:border-primary [&_blockquote]:pl-6 [&_blockquote]:font-display [&_blockquote]:text-2xl [&_blockquote]:leading-snug [&_blockquote]:text-foreground',
  '[&_img]:my-10 [&_img]:w-full [&_img]:rounded-2xl [&_figcaption]:mt-3 [&_figcaption]:text-sm [&_figcaption]:text-muted-foreground',
  '[&_hr]:my-12 [&_hr]:border-border',
  '[&_code]:rounded-md [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[0.875em]',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-secondary [&_pre]:p-5 [&_pre]:text-sm [&_pre]:leading-relaxed [&_pre]:text-secondary-foreground',
  '[&_pre_code]:bg-transparent [&_pre_code]:p-0',
].join(' ')

/**
 * Renders CMS rich text. Strapi's `richtext` fields hold Markdown: rendered to
 * React elements like the rich-text section, raw HTML shown as text, never
 * injected.
 */
export function Prose({ source, className }: { source: string; className?: string }) {
  return (
    <div className={className ? `${proseClasses} ${className}` : proseClasses}>
      <Markdown source={source} />
    </div>
  )
}
