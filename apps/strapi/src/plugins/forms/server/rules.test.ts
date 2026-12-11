import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addField, condition, createDefinition, resolveForm } from '@cms/forms';

import {
  availability,
  canSeeForm,
  columnName,
  completionRate,
  confirmationEmail,
  csvCell,
  perDay,
  safeRedirect,
  signWebhook,
  staffEmail,
  staffRecipients,
  submitterEmail,
  successAction,
  tokenMatches,
  verifyWebhook,
  webhookBackoff,
  webhookUrlProblem,
  withoutPasswords,
  xlsxRow,
} from './rules.ts';

const form = () => {
  let definition = createDefinition({ locales: ['en', 'fr'] });
  definition = addField(definition, 'shortText', { name: 'name', label: { en: 'Name', fr: 'Nom' } }).definition;
  definition = addField(definition, 'email', { name: 'email', label: 'Email' }).definition;
  definition = addField(definition, 'select', { name: 'team', label: 'Team', options: [{ value: 'sales', label: 'Sales' }, { value: 'support', label: 'Support' }] }).definition;
  definition = addField(definition, 'password', { name: 'secret', label: 'Secret' }).definition;
  return definition;
};

describe('availability', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');
  it('follows status, dates and capacity', () => {
    assert.equal(availability({ formStatus: 'draft' }, now), 'closed');
    assert.equal(availability({ formStatus: 'closed' }, now), 'closed');
    assert.equal(availability({ formStatus: 'published' }, now), 'open');
    assert.equal(availability({ formStatus: 'published', opensAt: '2026-06-02T00:00:00Z' }, now), 'scheduled');
    assert.equal(availability({ formStatus: 'published', closesAt: '2026-06-01T11:59:59Z' }, now), 'closed');
    assert.equal(availability({ formStatus: 'published', maxSubmissions: 2, submissionCount: 2 }, now), 'full');
    assert.equal(availability({ formStatus: 'published', maxSubmissions: 2, submissionCount: 1 }, now), 'open');
  });

  it('compares tokens exactly', () => {
    assert.equal(tokenMatches('abc', 'abc'), true);
    assert.equal(tokenMatches('abc', 'abd'), false);
    assert.equal(tokenMatches('abc', undefined), false);
    assert.equal(tokenMatches(null, ''), false);
  });
});

describe('per-form roles', () => {
  const editor = { id: 1, roles: [{ id: 2, code: 'strapi-editor' }] };
  const superAdmin = { id: 2, roles: [{ id: 1, code: 'strapi-super-admin' }] };
  it('restricts to the listed roles, super admins always', () => {
    assert.equal(canSeeForm(editor, { allowedRoles: [] }), true);
    assert.equal(canSeeForm(editor, { allowedRoles: null }), true);
    assert.equal(canSeeForm(editor, { allowedRoles: [2] }), true);
    assert.equal(canSeeForm(editor, { allowedRoles: [3] }), false);
    assert.equal(canSeeForm(superAdmin, { allowedRoles: [3] }), true);
    assert.equal(canSeeForm(null, { allowedRoles: [] }), false);
  });
});

describe('success action', () => {
  const resolved = resolveForm(form(), 'fr');
  it('pipes answers into the message in the locale', () => {
    assert.deepEqual(successAction({ type: 'message', message: { en: 'Thanks {{name}}', fr: 'Merci {{name}}' } }, resolved, { name: 'Ada' }), { type: 'message', message: 'Merci Ada' });
    assert.deepEqual(successAction(null, resolved), { type: 'message', message: 'Merci ! Vos réponses ont bien été envoyées.' });
    assert.deepEqual(successAction({ type: 'another' }, resolved), { type: 'another', message: 'Merci ! Vos réponses ont bien été envoyées.', anotherLabel: 'Envoyer une autre réponse' });
  });

  it('only redirects to http(s) or a site path', () => {
    assert.deepEqual(successAction({ type: 'redirect', url: '/thanks' }, resolved), { type: 'redirect', url: '/thanks' });
    assert.equal(successAction({ type: 'redirect', url: 'javascript:alert(1)' }, resolved).type, 'message');
    assert.equal(safeRedirect('//evil.example'), null);
    assert.equal(safeRedirect('/\\evil.example'), null);
    assert.equal(safeRedirect('https://example.com/x'), 'https://example.com/x');
  });
});

describe('notifications', () => {
  const resolved = resolveForm(form(), 'en');
  const answers = { name: 'Ada', email: 'Ada@Example.com', team: 'support', secret: 'scrypt$x$y' };
  it('routes staff emails by condition and by answer', () => {
    const settings = {
      staff: [
        { to: ['all@example.com'] },
        { to: ['sales@example.com'], when: condition('team', 'equals', 'sales') },
        { to: ['help@example.com', 'not an email'], when: condition('team', 'equals', 'support') },
        { toField: 'email' },
      ],
    };
    assert.deepEqual(staffRecipients(settings, answers, resolved), ['all@example.com', 'help@example.com']);
    assert.deepEqual(staffRecipients(null, answers, resolved), []);
  });

  it('sends to an answer only when the editor chose the addresses or trusted the field', () => {
    let definition = form();
    definition = addField(definition, 'select', { name: 'desk', label: 'Desk', options: [{ value: 'sales@example.com', label: 'Sales' }, { value: 'help@example.com', label: 'Help' }] }).definition;
    const withDesk = resolveForm(definition, 'en');
    // A visitor's typed address is not a recipient unless the editor said so.
    assert.deepEqual(staffRecipients({ staff: [{ toField: 'email' }] }, { email: 'victim@example.org' }, withDesk), []);
    assert.deepEqual(staffRecipients({ staff: [{ toField: 'email', toFieldTrusted: true }] }, { email: 'Ada@Example.com' }, withDesk), ['ada@example.com']);
    // A select whose options are addresses: the chosen option, and only an option.
    assert.deepEqual(staffRecipients({ staff: [{ toField: 'desk' }] }, { desk: 'help@example.com' }, withDesk), ['help@example.com']);
    assert.deepEqual(staffRecipients({ staff: [{ toField: 'desk' }] }, { desk: 'victim@example.org' }, withDesk), []);
    // Any other field, or no form to check against: nothing.
    assert.deepEqual(staffRecipients({ staff: [{ toField: 'name', toFieldTrusted: true }] }, { name: 'x@example.org' }, withDesk), []);
    assert.deepEqual(staffRecipients({ staff: [{ toField: 'desk' }] }, { desk: 'help@example.com' }), []);
  });

  it('writes the staff summary without passwords, the confirmation in the visitor language', () => {
    const staff = staffEmail({ formName: 'Contact <b>', form: resolved, answers, submissionId: 'abc', adminUrl: 'https://cms.example/admin/x' });
    assert.match(staff.text, /Name: Ada/);
    assert.doesNotMatch(staff.text, /scrypt/);
    assert.match(staff.html, /Contact &lt;b&gt;/);
    const fr = resolveForm(form(), 'fr');
    const confirmation = confirmationEmail({ enabled: true, includeAnswers: true }, { form: fr, title: 'Inscription', answers });
    assert.equal(confirmation.subject, 'Nous avons bien reçu vos réponses');
    assert.match(confirmation.text, /« Inscription »/);
    assert.match(confirmation.text, /Nom: Ada/);
    const custom = confirmationEmail({ subject: { en: 'Hi {{name}}' }, body: { en: 'Dear {{name}}, see {{form}}' } }, { form: resolved, title: '{{secret}}', answers });
    assert.equal(custom.subject, 'Hi Ada');
    assert.doesNotMatch(custom.text, /scrypt/);
  });

  it('finds the submitter email', () => {
    assert.equal(submitterEmail(resolved, answers), 'ada@example.com');
    assert.equal(submitterEmail(resolved, { name: 'x' }), null);
  });
});

describe('webhooks', () => {
  it('signs and verifies with a timestamp', () => {
    const header = signWebhook('secret', '{"a":1}', 1_700_000_000);
    assert.match(header, /^t=1700000000,v1=[0-9a-f]{64}$/);
    assert.equal(verifyWebhook('secret', '{"a":1}', header, 300, 1_700_000_100), true);
    assert.equal(verifyWebhook('secret', '{"a":2}', header, 300, 1_700_000_100), false);
    assert.equal(verifyWebhook('other', '{"a":1}', header, 300, 1_700_000_100), false);
    assert.equal(verifyWebhook('secret', '{"a":1}', header, 300, 1_700_001_000), false);
  });

  it('backs off exponentially up to an hour', () => {
    const half = () => 0.5;
    assert.deepEqual([1, 2, 3, 8, 20].map((attempt) => webhookBackoff(attempt, half)), [30, 60, 120, 3600, 3600]);
  });

  it('wants https URLs', () => {
    assert.equal(webhookUrlProblem('https://hooks.example.com/x'), null);
    assert.equal(webhookUrlProblem('http://localhost:9000/x'), null);
    assert.equal(webhookUrlProblem('http://hooks.example.com/x'), 'must be an https URL');
    assert.equal(webhookUrlProblem('https://user:pw@hooks.example.com'), 'must not carry credentials');
    assert.equal(webhookUrlProblem('nope'), 'is not a URL');
  });
});

describe('exports', () => {
  it('neutralizes formulas in CSV and XLSX cells', () => {
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(csvCell('+1'), "'+1");
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell(null), '');
    assert.equal(xlsxRow(2, ['=cmd', 3, '<b>&']), '<row r="2"><c r="A2" t="inlineStr"><is><t xml:space="preserve">\'=cmd</t></is></c><c r="B2"><v>3</v></c><c r="C2" t="inlineStr"><is><t xml:space="preserve">&lt;b&gt;&amp;</t></is></c></row>');
    assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });
});

describe('statistics', () => {
  it('fills the days without data, rates completion', () => {
    assert.deepEqual(perDay([{ day: '2026-01-02', count: 2 }], new Date('2026-01-01T00:00:00Z'), new Date('2026-01-03T10:00:00Z')), [
      { day: '2026-01-01', count: 0 },
      { day: '2026-01-02', count: 2 },
      { day: '2026-01-03', count: 0 },
    ]);
    assert.equal(completionRate(0, 3), null);
    assert.equal(completionRate(4, 3), 0.75);
    assert.equal(completionRate(2, 3), 1);
  });
});

describe('personal data export', () => {
  it('leaves password answers out (password fields, and any stored hash)', () => {
    const definition = form();
    const answers = { name: 'Ada', secret: 'scrypt$x$y', team: 'sales' };
    assert.deepEqual(withoutPasswords(definition, answers), { name: 'Ada', team: 'sales' });
    assert.deepEqual(withoutPasswords(null, { a: 'scrypt$salt$hash', b: ['scrypt$1$2', 'keep'], c: { d: 'scrypt$3$4' } }), { b: ['keep'], c: {} });
  });
});
