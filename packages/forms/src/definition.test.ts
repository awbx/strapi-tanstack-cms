import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addField, createDefinition, setRule } from './builder.ts';
import { validateDefinition } from './definition.ts';
import type { FormDefinition } from './types.ts';

const base = () => addField(addField(createDefinition({ locales: ['en'] }), 'shortText', { name: 'a' }).definition, 'number', { name: 'b' }).definition;
const messages = (input: unknown) => validateDefinition(input).errors.map((error) => error.message);

function mutate(change: (definition: FormDefinition) => void) {
  const definition = structuredClone(base());
  change(definition);
  return definition;
}

describe('validateDefinition', () => {
  it('accepts a builder-made form', () => {
    assert.deepEqual(validateDefinition(base()), { ok: true, errors: [], warnings: [] });
  });

  it('checks the envelope', () => {
    assert.deepEqual(messages(null), ['The definition must be a JSON object']);
    assert.match(messages({ ...base(), version: 2 })[0], /version must be 1/);
    assert.match(messages({ ...base(), locales: [] })[0], /locales/);
    assert.match(messages({ ...base(), defaultLocale: 'fr' })[0], /defaultLocale/);
    assert.match(messages({ ...base(), schema: { type: 'string' } })[0], /type "object"/);
    assert.match(messages({ ...base(), uischema: { type: 'Nope' } })[0], /UI schema element/);
  });

  it('checks fields', () => {
    assert.match(messages(mutate((d) => (d.schema.properties!['bad name'] = { type: 'string' })))[0], /not a valid field name/);
    assert.match(messages(mutate((d) => (d.schema.properties!.c = { type: 'object' })))[0], /unknown field type/);
    assert.match(messages(mutate((d) => d.schema.required!.push('zzz')))[0], /"zzz" is required but is not a field/);
    assert.match(messages(mutate((d) => (d.schema.properties!.a.pattern = '(')))[0], /invalid pattern/);
    assert.match(messages(mutate((d) => (d.schema.properties!.a.pattern = 'a'.repeat(600))))[0], /pattern longer/);
    // ReDoS: nested repetition and backreferences run in exponential time on a crafted answer.
    assert.match(messages(mutate((d) => (d.schema.properties!.a.pattern = '^(a+)+$')))[0], /unsafe pattern/);
    assert.match(messages(mutate((d) => (d.schema.properties!.a.pattern = '^(\\w+\\s?)*$')))[0], /unsafe pattern/);
    assert.match(messages(mutate((d) => (d.schema.properties!.a.pattern = '^(.)\\1$')))[0], /unsafe pattern/);
    assert.deepEqual(messages(mutate((d) => (d.schema.properties!.a.pattern = '^[a-z]+(-[a-z]+)*$'))), []);
    assert.match(messages(addField(base(), 'select', { name: 'c', options: [{ value: 'x', label: 'X' }, { value: 'x', label: 'Y' }] }).definition)[0], /unique/);
    assert.match(messages(addField(base(), 'file', { name: 'f', accept: ['image/svg+xml'] }).definition)[0], /cannot be accepted/);
    assert.match(messages(addField(base(), 'file', { name: 'f', accept: ['application/x-msdownload'] }).definition)[0], /cannot be accepted/);
    assert.match(messages(addField(base(), 'file', { name: 'f', accept: ['nonsense'] }).definition)[0], /not a MIME type/);
    assert.match(messages(addField(base(), 'calculated', { name: 'c', formula: '1 +' }).definition)[0], /Unexpected end/);
  });

  it('refuses consent links that are not http(s), mailto or a site path', () => {
    const withLink = (href: unknown) =>
      mutate((definition) => {
        definition.schema.properties!.a['x-cms'] = { ...definition.schema.properties!.a['x-cms'], link: { href, label: 'Privacy' } } as never;
      });
    for (const href of ['/privacy', 'https://example.com/privacy', 'mailto:dpo@example.com']) assert.deepEqual(messages(withLink(href)), [], href);
    for (const href of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<script>alert(1)</script>', '//evil.example', '/\\evil.example', 'vbscript:x', 42]) {
      assert.match(messages(withLink(href)).join(' '), /the link must be/, String(href));
    }
  });

  it('refuses calculated fields that depend on each other in a loop', () => {
    let definition = addField(base(), 'calculated', { name: 'x', formula: 'y + 1' }).definition;
    definition = addField(definition, 'calculated', { name: 'y', formula: 'x + 1' }).definition;
    assert.match(messages(definition)[0], /loop: x → y → x|loop: y → x → y/);
  });

  it('warns about unknown references in formulas and piping', () => {
    let definition = addField(base(), 'calculated', { name: 'x', formula: 'nope * 2' }).definition;
    definition = addField(definition, 'shortText', { name: 't', label: 'Hi {{ghost}}' }).definition;
    const report = validateDefinition(definition);
    assert.ok(report.ok);
    assert.ok(report.warnings.some((warning) => /"nope", which is not a field/.test(warning.message)));
    assert.ok(report.warnings.some((warning) => /\{\{ghost\}\} does not name a field/.test(warning.message.replace(/"/g, ''))));
  });

  it('checks the UI schema', () => {
    assert.match(messages(mutate((d) => (d.uischema as { elements: unknown[] }).elements.push({ type: 'Control', scope: '#/properties/ghost' })))[0], /"ghost" is not a field/);
    assert.match(messages(mutate((d) => (d.uischema as { elements: unknown[] }).elements.push({ type: 'Control', scope: 'properties/a' })))[0], /must look like/);
    assert.match(messages(mutate((d) => (d.uischema as { elements: unknown[] }).elements.push({ type: 'Category', elements: [] })))[0], /Category/);
    assert.match(messages(mutate((d) => (d.uischema as { elements: unknown[] }).elements.push({ type: 'Banner' })))[0], /Unknown UI element type/);
    assert.match(messages(setRule(base(), [0], { effect: 'SHOW', condition: { scope: '#/properties/ghost', schema: { const: 1 } } }))[0], /"ghost", which is not a field/);
    assert.match(messages(setRule(base(), [0], { effect: 'BLINK' as never, condition: { scope: '#/properties/b', schema: {} } }))[0], /rule effect/);
    assert.match(messages(setRule(base(), [0], { effect: 'SHOW', condition: { scope: '#/properties/b', schema: { type: 'nope' } } }))[0], /schema/);
    const twice = mutate((d) => (d.uischema as { elements: unknown[] }).elements.push({ type: 'Control', scope: '#/properties/a' }));
    assert.ok(validateDefinition(twice).warnings.some((warning) => /shown twice/.test(warning.message)));
    const notShown = mutate((d) => (d.uischema as { elements: unknown[] }).elements.pop());
    assert.ok(validateDefinition(notShown).warnings.some((warning) => /not shown anywhere/.test(warning.message)));
  });

  it('caps size', () => {
    const big = mutate((d) => (d.schema.properties!.a.description = 'x'.repeat(1_100_000)));
    assert.match(messages(big)[0], /larger than/);
  });
});
