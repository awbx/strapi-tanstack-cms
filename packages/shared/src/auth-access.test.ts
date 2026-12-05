import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { roleCan, roles, scopeOf, statement } from './auth-access.ts';

describe('scopeOf', () => {
  it('maps grants to any / own / none', () => {
    assert.equal(scopeOf(roles.reviewer, 'leadSubmission', 'read'), 'any');
    assert.equal(scopeOf(roles.member, 'leadSubmission', 'read'), 'own');
    assert.equal(scopeOf(roles.member, 'leadSubmission', 'read:any'), null);
    assert.equal(scopeOf(roles.member, 'leadSubmission', 'read:own'), 'own');
    assert.equal(scopeOf(roles.reviewer, 'leadSubmission', 'read:own'), 'own');
    assert.equal(scopeOf(roles.member, 'leadSubmission', 'approve'), null);
    assert.equal(scopeOf(roles.reviewer, 'leadSubmission', 'approve'), 'any');
    assert.equal(scopeOf(undefined, 'leadSubmission', 'create'), null);
  });
});

describe('roleCan', () => {
  it('is false for unknown roles', () => {
    assert.equal(roleCan(roles, 'member', 'leadSubmission', 'create'), true);
    assert.equal(roleCan(roles, 'authenticated', 'leadSubmission', 'create'), false);
    assert.equal(roleCan(roles, undefined, 'leadSubmission', 'create'), false);
  });

  it('every role action exists in the statement', () => {
    for (const role of Object.values(roles)) {
      for (const [resource, actions] of Object.entries(role)) {
        for (const action of actions) {
          assert.ok((statement as Record<string, readonly string[]>)[resource].includes(action));
        }
      }
    }
  });
});
