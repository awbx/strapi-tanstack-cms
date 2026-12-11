/** The submissions table's logic and the Share panel's URLs and snippets. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { embedUrl, iframeSnippet, publicUrls, scriptSnippet } from './share.ts';
import { activeFilters, arrange, parseSearch, withAnswerFilter, bars, columnsOf, filterInput, moveColumn, nextSort, prefsKey, readPrefs, toggleColumn, toSearch, withoutFilter, writePrefs, type TableField } from './table.ts';

const fields: TableField[] = [
  { path: 'name', label: 'Name', type: 'shortText', removed: false },
  { path: 'topic', label: 'Topic', type: 'radio', removed: false, options: [{ value: 'sales', label: 'Sales' }] },
  { path: 'cv', label: 'CV', type: 'file', removed: false },
  { path: 'age', label: 'Age', type: 'number', removed: false },
  { path: 'agree', label: 'Agree', type: 'consent', removed: false },
  { path: 'old', label: 'Old question', type: 'shortText', removed: true },
];

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
}

describe('columns', () => {
  it('fixed columns then one per field; the first four current fields shown by default', () => {
    const arranged = arrange(columnsOf(fields), null);
    assert.deepEqual(arranged.filter((column) => column.visible).map((column) => column.id), ['createdAt', 'submissionStatus', 'assignee', 'field:name', 'field:topic', 'field:cv', 'field:age']);
    assert.equal(arranged.find((column) => column.id === 'field:old')!.removed, true);
    assert.equal(arranged.find((column) => column.id === 'field:cv')!.sort, undefined, 'files are not sorted');
    assert.equal(arranged.find((column) => column.id === 'field:age')!.sort!.asc, 'answers.age:asc');
  });

  it('show/hide and order persist per user and form; new columns append', () => {
    const storage = memoryStorage();
    const key = prefsKey(7, 1);
    let arranged = arrange(columnsOf(fields), readPrefs(storage, key));
    let prefs = toggleColumn(arranged, 'field:old');
    prefs = moveColumn(arrange(columnsOf(fields), prefs), 'field:old', -1);
    writePrefs(storage, key, prefs);
    assert.equal(readPrefs(storage, prefsKey(7, 2)), null, 'other users keep theirs');
    arranged = arrange(columnsOf([...fields, { path: 'later', label: 'Later', type: 'email', removed: false }]), readPrefs(storage, key));
    const ids = arranged.map((column) => column.id);
    assert.ok(ids.indexOf('field:old') < ids.indexOf('field:agree'));
    assert.equal(arranged.find((column) => column.id === 'field:old')!.visible, true);
    assert.equal(ids.at(-1), 'field:later');
    assert.equal(readPrefs({ getItem: () => '{not json' }, key), null);
  });

  it('header clicks cycle descending, ascending, default', () => {
    const column = columnsOf(fields).find((candidate) => candidate.id === 'field:name')!;
    assert.equal(nextSort(column, undefined), 'answers.name:desc');
    assert.equal(nextSort(column, 'answers.name:desc'), 'answers.name:asc');
    assert.equal(nextSort(column, 'answers.name:asc'), undefined);
  });
});

describe('filters and query', () => {
  it('picks an input per field type', () => {
    assert.deepEqual(fields.map(filterInput), ['text', 'options', 'none', 'number', 'boolean', 'text']);
  });

  it('builds the list and export query strings with answers[path] filters', () => {
    const query = { q: 'ada', submissionStatus: 'new', sort: 'answers.age:asc', answers: { topic: 'sales', name: '' } };
    assert.equal(decodeURIComponent(toSearch(query)), 'submissionStatus=new&q=ada&sort=answers.age:asc&page=1&pageSize=25&answers[topic]=sales');
    assert.equal(decodeURIComponent(toSearch({ ...query, page: '3' }, { forExport: true })), 'submissionStatus=new&q=ada&answers[topic]=sales');
    const chips = activeFilters(query, fields);
    assert.deepEqual(chips.map((chip) => `${chip.label}=${chip.value}`), ['submissionStatus=new', 'Topic=Sales']);
    assert.deepEqual(withoutFilter(query, 'answers.topic').answers, { name: '' });
    assert.equal(withoutFilter(query, 'submissionStatus').submissionStatus, undefined);
  });

  it('reads the query string back, answer filters included', () => {
    const query = { q: 'a&b', submissionStatus: 'new', page: '2', answers: { topic: 'sales', 'attendees.name': 'Bob' } };
    assert.deepEqual(parseSearch(toSearch(query)), { ...query, pageSize: '25' });
    assert.deepEqual(parseSearch('answers[topic]=&q='), {});
    const next = withAnswerFilter(query, 'topic', '');
    assert.deepEqual(next.answers, { 'attendees.name': 'Bob' });
    assert.equal(next.page, '1');
    assert.deepEqual(withAnswerFilter({}, 'age', '42').answers, { age: '42' });
  });

  it('scales per-day bars to the chart', () => {
    const drawn = bars([{ day: 'a', count: 0 }, { day: 'b', count: 4 }, { day: 'c', count: 2 }], 300, 100);
    assert.deepEqual(drawn.map((bar) => bar.height), [0, 100, 50]);
    assert.equal(drawn[1].y, 0);
  });
});

describe('share', () => {
  const input = { siteUrl: 'https://example.com', slug: 'survey', locales: ['en', 'fr'], defaultLocale: 'en', access: 'public' as const };

  it('URLs per locale, with the token for unlisted forms', () => {
    assert.deepEqual(publicUrls(input).map((entry) => entry.url), ['https://example.com/forms/survey', 'https://example.com/fr/forms/survey']);
    const unlisted = { ...input, access: 'unlisted' as const, accessToken: 'a+b' };
    assert.equal(embedUrl(unlisted, 'fr'), 'https://example.com/fr/forms/survey/embed?token=a%2Bb');
  });

  it('snippets in the SPEC "Embedding" format, attributes escaped', () => {
    assert.equal(
      iframeSnippet(input, 'en', 'Say "hi"'),
      '<iframe src="https://example.com/forms/survey/embed" title="Say &quot;hi&quot;" width="100%" height="800" style="border:0;max-width:100%" loading="lazy"></iframe>',
    );
    assert.equal(scriptSnippet(input, 'en'), '<script src="https://example.com/forms/embed.js" data-form="survey" async></script>');
    assert.equal(scriptSnippet({ ...input, access: 'unlisted', accessToken: 'tok' }, 'fr'), '<script src="https://example.com/forms/embed.js" data-form="survey" data-locale="fr" data-token="tok" async></script>');
  });
});
