import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { emailConfig } from './email.ts';

describe('emailConfig', () => {
  it('keeps the default provider without SMTP_HOST', () => {
    assert.equal(emailConfig({}), undefined);
  });

  it('needs a sender', () => {
    assert.throws(() => emailConfig({ SMTP_HOST: 'mailpit' }), /EMAIL_FROM/);
  });

  it('sends through nodemailer, with auth only when given', () => {
    const { config } = emailConfig({ SMTP_HOST: 'mailpit', SMTP_PORT: '1025', EMAIL_FROM: 'CMS <no-reply@example.com>' })!;
    assert.equal(config.provider, 'nodemailer');
    assert.deepEqual(config.providerOptions, { host: 'mailpit', port: 1025, secure: false });
    assert.equal(config.settings.defaultReplyTo, 'CMS <no-reply@example.com>');

    const tls = emailConfig({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', SMTP_USERNAME: 'u', SMTP_PASSWORD: 'p', EMAIL_FROM: 'a@example.com' })!;
    assert.equal(tls.config.providerOptions.secure, true);
    assert.deepEqual(tls.config.providerOptions.auth, { user: 'u', pass: 'p' });
  });
});
