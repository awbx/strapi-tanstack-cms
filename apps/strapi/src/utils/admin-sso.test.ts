import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { adminSsoUserMapping } from './admin-sso.ts';

describe('admin SSO user mapping (oidc-sso userMapping)', () => {
  it('maps a verified email and the names', () => {
    assert.deepEqual(adminSsoUserMapping({ email: 'Ada@Example.com', email_verified: true, given_name: 'Ada', family_name: 'Lovelace' }), {
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
    assert.deepEqual(adminSsoUserMapping({ email: 'grace@example.com', email_verified: true, name: 'Grace Brewster Hopper' }), {
      email: 'grace@example.com',
      firstName: 'Grace',
      lastName: 'Brewster Hopper',
    });
  });

  it('Entra ID: the email counts only with xms_edov (the domain is verified in the tenant)', () => {
    assert.equal(adminSsoUserMapping({ email: 'ada@example.com', xms_edov: true, tid: 't' }).email, 'ada@example.com');
    assert.throws(() => adminSsoUserMapping({ email: 'ada@example.com', tid: 't' }), /verified/);
    assert.throws(() => adminSsoUserMapping({ email: 'ada@example.com', xms_edov: false, tid: 't' }), /verified/);
  });

  it('refuses an unverified email (an IdP account can claim any address: admin takeover)', () => {
    for (const claims of [{ email: 'admin@example.com' }, { email: 'admin@example.com', email_verified: false }, { email: 'admin@example.com', email_verified: 'false' }]) {
      assert.throws(() => adminSsoUserMapping(claims), /verified/, JSON.stringify(claims));
    }
  });

  it("single-tenant Entra issuer: the tenant's own UPN or mail counts for that tenant only", () => {
    const tenant = '00000000-0000-0000-0000-000000000000';
    const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
    // The shared app registration sends no `email`/`xms_edov`: the UPN of the issuer's tenant is used.
    assert.equal(adminSsoUserMapping({ preferred_username: 'Ada@Um6p.ma', tid: tenant, name: 'Ada L' }, { issuer }).email, 'ada@um6p.ma');
    assert.equal(adminSsoUserMapping({ email: 'ada@um6p.ma', tid: tenant }, { issuer }).email, 'ada@um6p.ma');
    // Another tenant's token, or a multi-tenant issuer, gets no such trust.
    assert.throws(() => adminSsoUserMapping({ preferred_username: 'admin@um6p.ma', tid: 'other-tenant' }, { issuer }), /email/);
    for (const multi of ['common', 'organizations', 'consumers']) {
      assert.throws(
        () => adminSsoUserMapping({ preferred_username: 'admin@um6p.ma', tid: tenant }, { issuer: `https://login.microsoftonline.com/${multi}/v2.0` }),
        /email/,
      );
    }
    // A non-email UPN is still refused.
    assert.throws(() => adminSsoUserMapping({ preferred_username: 'not-an-email', tid: tenant }, { issuer }), /email/);
  });

  it('never takes preferred_username as the email', () => {
    assert.throws(() => adminSsoUserMapping({ preferred_username: 'admin@example.com', email_verified: true }), /email/);
    assert.equal(
      adminSsoUserMapping({ preferred_username: 'admin@example.com', email: 'ada@example.com', email_verified: true }).email,
      'ada@example.com',
    );
  });
});
