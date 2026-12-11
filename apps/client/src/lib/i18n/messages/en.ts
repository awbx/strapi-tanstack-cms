/**
 * English UI strings: the source catalog. Every key here is a `t()` key, and
 * every other catalog has the same shape (catalogs.test.ts).
 *
 * - `{name}` is a placeholder (`t('key', { name })`).
 * - `{ one, other }` (CLDR plural categories) is chosen by `count`.
 * - Group keys by area; keep the wording plain, as the rest of the site.
 */
import type { MessageTree } from '../translate'

export const en = {
  common: {
    close: 'Close',
    loading: 'Loading…',
    saving: 'Saving…',
    sending: 'Sending…',
    edit: 'Edit',
    none: 'None',
    notGiven: 'Not given',
    previous: 'Previous',
    next: 'Next',
    all: 'All',
    optional: 'Optional',
    required: 'required',
    homePage: 'Go to the home page',
  },
  nav: {
    home: 'Home',
    main: 'Main navigation',
    mobile: 'Mobile navigation',
    openMenu: 'Open menu',
    menu: 'Menu',
    signIn: 'Sign in',
    account: 'Account',
    loadingPage: 'Loading page',
  },
  layout: {
    announcement: 'Announcement',
    siteHeader: 'Site header',
    siteFooter: 'Site footer',
  },
  footer: {
    newsletter: 'Newsletter',
    rights: '© {year} All rights reserved.',
  },
  banner: {
    announcements: 'Announcements',
    previous: 'Previous announcement',
    next: 'Next announcement',
    dismiss: 'Dismiss announcements',
  },
  preview: {
    mode: 'Preview mode',
    draft: 'draft version',
    published: 'published version',
    exit: 'Exit preview',
  },
  language: {
    label: 'Language',
    current: 'Language: {name}',
    fallback: {
      page: 'This page isn’t available in {language} yet. Showing the {fallback} version.',
      article: 'This article isn’t available in {language} yet. Showing the {fallback} version.',
      event: 'This event isn’t available in {language} yet. Showing the {fallback} version.',
    },
  },
  lists: {
    pagination: 'Pagination',
    page: 'Page {page}',
    categories: 'Categories',
  },
  search: {
    button: 'Search',
    title: 'Search',
    label: 'Search the site',
    help: 'Results appear as you type. Use the arrow keys to move through them and Enter to open one.',
    placeholder: 'Search pages, articles and events',
    typeToSearch: 'Type to search pages, articles and events.',
    searching: 'Searching…',
    heading: 'Results',
    results: { one: '{count} result', other: '{count} results' },
    resultsFor: { one: '{count} result for “{query}”.', other: '{count} results for “{query}”.' },
    resultsForIn: { one: '{count} result for “{query}” in {scope}.', other: '{count} results for “{query}” in {scope}.' },
    noResultsFor: 'No results for “{query}”.',
    noResultsForIn: 'No results for “{query}” in {scope}.',
    seeAll: 'See all results for “{query}”',
    intro: 'Pages, articles and events.',
    introIn: 'Pages, articles and events in {language}.',
    types: 'Result types',
    emptyTitle: 'What are you looking for?',
    emptyText: 'Type a word or two above. Results come from every published page, article and event.',
    noResultsTitle: 'No results for “{query}”',
    elsewhere: { one: 'Nothing in {scope}, but {count} result elsewhere.', other: 'Nothing in {scope}, but {count} results elsewhere.' },
    tryOther: 'Check the spelling, or try fewer or different words.',
    showAll: 'Show all results',
    unavailableTitle: 'Search is unavailable',
    unavailable: 'Search is unavailable right now. Please try again in a moment.',
    metaQuery: 'Search: {query}',
    metaDescription: 'Search the site’s pages, articles and events.',
    type: {
      page: 'Page',
      article: 'Article',
      event: 'Event',
    },
    typePlural: {
      page: 'Pages',
      article: 'Articles',
      event: 'Events',
    },
    /** "in {scope}": the type's plural as the sentence reads it. */
    scope: {
      page: 'pages',
      article: 'articles',
      event: 'events',
    },
  },
} as const satisfies MessageTree
