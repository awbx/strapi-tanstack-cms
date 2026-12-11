import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { changedFields, comparableKeys, populateFor, stableJson, type GetModel } from './diff.ts';

const models: Record<string, { attributes: Record<string, Record<string, unknown>> }> = {
  'api::article.article': {
    attributes: {
      title: { type: 'string' },
      body: { type: 'json' },
      publishedOn: { type: 'datetime' },
      cover: { type: 'media' },
      category: { type: 'relation', relation: 'manyToOne', target: 'api::category.category' },
      tags: { type: 'relation', relation: 'manyToMany', target: 'api::tag.tag' },
      seo: { type: 'component', component: 'meta.seo' },
      sections: { type: 'dynamiczone', components: ['sections.hero', 'sections.text'] },
      owner: { type: 'relation', relation: 'morphToOne' },
      updatedAt: { type: 'datetime' },
      locale: { type: 'string' },
    },
  },
  'meta.seo': { attributes: { metaTitle: { type: 'string' }, image: { type: 'media' } } },
  'sections.hero': { attributes: { heading: { type: 'string' }, buttons: { type: 'component', component: 'elements.button', repeatable: true } } },
  'sections.text': { attributes: { text: { type: 'text' } } },
  'elements.button': { attributes: { label: { type: 'string' }, url: { type: 'string' } } },
};
const getModel: GetModel = (uid) => models[uid] as ReturnType<GetModel>;
const UID = 'api::article.article';

describe('comparableKeys', () => {
  it('keeps known attributes, drops system fields, morph relations and unknown keys', () => {
    assert.deepEqual(comparableKeys(getModel, UID, ['title', 'title', 'updatedAt', 'locale', 'owner', 'nope', 'seo']), ['title', 'seo']);
  });
});

describe('populateFor', () => {
  it('populates relations and media as ids, components and dynamic zones deep', () => {
    assert.deepEqual(populateFor(getModel, UID, ['title', 'cover', 'category', 'seo', 'sections']), {
      cover: { fields: ['id'] },
      category: { fields: ['id'] },
      seo: { populate: { image: { fields: ['id'] } } },
      sections: {
        on: {
          'sections.hero': { populate: { buttons: true } },
          'sections.text': true,
        },
      },
    });
  });
});

describe('changedFields', () => {
  const base = {
    title: 'Hello',
    body: { a: 1, b: [1, 2] },
    publishedOn: new Date('2026-01-01T00:00:00Z'),
    cover: { id: 4 },
    category: { id: 7 },
    tags: [{ id: 1 }, { id: 2 }],
    seo: { id: 10, metaTitle: 'Meta', image: null },
    sections: [{ id: 20, __component: 'sections.hero', heading: 'Hi', buttons: [{ id: 30, label: 'Go', url: '/go' }] }],
  };
  const keys = Object.keys(base);

  it('reports nothing when only database ids of components changed', () => {
    const after = {
      ...base,
      body: { b: [1, 2], a: 1 },
      publishedOn: '2026-01-01T00:00:00.000Z',
      seo: { id: 11, metaTitle: 'Meta', image: null },
      sections: [{ id: 21, __type: 'sections.hero', heading: 'Hi', buttons: [{ id: 31, label: 'Go', url: '/go' }] }],
    };
    assert.deepEqual(changedFields(getModel, UID, keys, base, after), []);
  });

  it('names each field that changed, including nested components and relation order', () => {
    const after = {
      ...base,
      title: 'Hello!',
      cover: null,
      tags: [{ id: 2 }, { id: 1 }],
      sections: [{ id: 20, __component: 'sections.hero', heading: 'Hi', buttons: [{ id: 30, label: 'Go now', url: '/go' }] }],
    };
    assert.deepEqual(changedFields(getModel, UID, keys, base, after), ['title', 'cover', 'tags', 'sections']);
  });

  it('treats a missing version as empty', () => {
    assert.deepEqual(changedFields(getModel, UID, ['title', 'seo'], null, { title: 'x', seo: null }), ['title']);
  });
});

describe('stableJson', () => {
  it('ignores key order', () => {
    assert.equal(stableJson({ b: 1, a: { d: 1, c: 2 } }), stableJson({ a: { c: 2, d: 1 }, b: 1 }));
  });
});
