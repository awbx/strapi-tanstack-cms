/**
 * The answers search, as the Content Manager's (a magnifier that opens a
 * search bar), but searching as you type: the query changes 300 ms after
 * the last key (one request, not one per key).
 */
import * as React from 'react';

import { IconButton, SearchForm, Searchbar } from '@strapi/design-system';
import { Search } from '@strapi/icons';

import { useT } from '../utils/i18n';

/** The value after it stopped changing for `delay` ms. */
function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useT();
  const [text, setText] = React.useState(value);
  const [open, setOpen] = React.useState(Boolean(value));
  const input = React.useRef<HTMLInputElement>(null);
  const debounced = useDebounced(text, 300);
  const latest = React.useRef(onChange);
  latest.current = onChange;

  // The URL changed elsewhere (a tag removed, back button): follow it.
  React.useEffect(() => setText((current) => (current.trim() === value ? current : value)), [value]);
  React.useEffect(() => {
    if (debounced.trim() !== value) latest.current(debounced.trim());
    // Only when the typed text settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  React.useLayoutEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const label = t('filters.search', 'Search the answers');
  if (!open)
    return (
      <IconButton label={label} onClick={() => setOpen(true)}>
        <Search />
      </IconButton>
    );
  return (
    <SearchForm
      onSubmit={(event: React.FormEvent) => {
        event.preventDefault();
        if (text.trim() !== value) onChange(text.trim());
      }}
    >
      <Searchbar
        ref={input}
        name="search"
        value={text}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value)}
        onClear={() => {
          setText('');
          onChange('');
        }}
        onBlur={(event: React.FocusEvent<HTMLInputElement>) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node) && event.currentTarget.value === '') setOpen(false);
        }}
        clearLabel={t('filters.clearSearch', 'Clear the search')}
        placeholder={t('filters.searchPlaceholder', 'Search')}
        data-testid="submissions-search"
      >
        {label}
      </Searchbar>
    </SearchForm>
  );
}
