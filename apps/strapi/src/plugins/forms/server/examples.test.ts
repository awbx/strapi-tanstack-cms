import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { missingTranslations, resolveForm, stepPath, validateDefinition, validateSubmission, type FormDefinition } from '@cms/forms';

import { EXAMPLE_FORMS } from './examples.ts';

const definitionOf = (slug: string): FormDefinition => EXAMPLE_FORMS.find((example) => example.slug === slug)!.definition();
const errorPaths = (result: { errors: Array<{ path: string[] }> }) => result.errors.map((error) => error.path.join('.')).sort();

describe('example forms', () => {
  for (const example of EXAMPLE_FORMS) {
    it(`${example.slug}: a valid definition, translated in en and fr`, () => {
      const definition = example.definition();
      const report = validateDefinition(definition);
      assert.deepEqual(report.errors, []);
      assert.deepEqual(report.warnings, []);
      assert.deepEqual(missingTranslations(definition), []);
      assert.equal(resolveForm(definition, 'fr').locale, 'fr');
    });
  }

  it('event registration: attendees, the seats count', () => {
    const form = resolveForm(definitionOf('event-registration'), 'en');
    const result = validateSubmission(form, {
      name: { first: 'Ada', last: 'Lovelace' },
      email: 'ada@example.com',
      ticket: 'standard',
      attendees: [{ name: 'Charles', diet: 'vegan' }, { name: 'Mary' }],
      terms: true,
    });
    assert.deepEqual(result.errors, []);
    assert.equal(result.data.seats, 3);
    const missing = validateSubmission(form, { email: 'ada@example.com', ticket: 'standard', attendees: [{}], terms: false });
    assert.deepEqual(errorPaths(missing), ['attendees.0.name', 'name', 'terms']);
  });

  it('job application: files listed, portfolio required for designers', () => {
    const form = resolveForm(definitionOf('job-application'), 'fr');
    const ref = 'a'.repeat(32);
    const base = { name: { first: 'A', last: 'B' }, email: 'a@example.com', phone: '+33612345678', cv: [ref], motivation: 'Because.', privacy: true };
    const developer = validateSubmission(form, { ...base, position: 'developer' });
    assert.deepEqual(developer.errors, []);
    assert.deepEqual(developer.files.map((use) => [use.path, use.refs]), [['cv', [ref]]]);
    const designer = validateSubmission(form, { ...base, position: 'designer' });
    assert.deepEqual(errorPaths(designer), ['portfolio']);
    assert.match(designer.errors[0].message, /obligatoire|Renseignez|requis/i);
  });

  it('satisfaction survey: the follow-up questions appear with their answers', () => {
    const form = resolveForm(definitionOf('satisfaction-survey'), 'en');
    const happy = validateSubmission(form, { overall: 5, nps: 9, improve: 'nothing', contactMe: false });
    assert.deepEqual(happy.errors, []);
    assert.deepEqual(happy.hidden, ['improve']);
    const contact = validateSubmission(form, { overall: 2, nps: 3, contactMe: true });
    assert.deepEqual(errorPaths(contact), ['email']);
  });

  it('quote request: skip logic, conditional fields and the estimate', () => {
    const definition = definitionOf('quote-request');
    const form = resolveForm(definition, 'en');
    const contact = { company: 'Acme', name: { first: 'Ada', last: 'L' }, email: 'ada@example.com' };
    const web = validateSubmission(form, { ...contact, service: 'web', pages: 10, extras: ['blog', 'shop'], urgent: true, estimate: 1 });
    assert.deepEqual(web.errors, []);
    assert.equal(web.data.estimate, (10 * 350 + 600 + 2000) * 1.25);
    assert.deepEqual(web.steps, [0, 1, 2, 3]);
    const consulting = validateSubmission(form, { ...contact, service: 'consulting', hours: 10, pages: 3, extras: ['blog'] });
    assert.deepEqual(consulting.errors, []);
    assert.equal(consulting.data.estimate, 1200);
    assert.deepEqual(consulting.steps, [0, 1, 3]);
    assert.deepEqual(consulting.hidden.sort(), ['extras', 'pages']);
    assert.deepEqual(stepPath(form.uischema, { service: 'app' }), [0, 1, 3]);
    const missing = validateSubmission(form, { ...contact, service: 'app' });
    assert.deepEqual(errorPaths(missing), ['screens']);
  });
});
