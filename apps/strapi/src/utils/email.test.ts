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

  it("reads the platform's smtp Secret names (MAIL_FROM, SMTP_USER)", () => {
    const { config } = emailConfig({ SMTP_HOST: 'live.smtp.mailtrap.io', SMTP_PORT: '587', SMTP_USER: 'api', SMTP_PASSWORD: 't', MAIL_FROM: 'no-reply@the platform.com' })!;
    assert.equal(config.settings.defaultFrom, 'no-reply@the platform.com');
    assert.deepEqual(config.providerOptions.auth, { user: 'api', pass: 't' });
    assert.equal(config.providerOptions.secure, false);
  });

  it('requires STARTTLS with TLS 1.2+ on a remote server; not on a local catcher', () => {
    const remote = emailConfig({ SMTP_HOST: 'live.smtp.mailtrap.io', SMTP_PORT: '587', SMTP_SECURE: 'false', EMAIL_FROM: 'a@example.com' })!;
    assert.equal(remote.config.providerOptions.requireTLS, true);
    assert.deepEqual(remote.config.providerOptions.tls, { minVersion: 'TLSv1.2' });
    const implicit = emailConfig({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', EMAIL_FROM: 'a@example.com' })!;
    assert.equal(implicit.config.providerOptions.requireTLS, undefined);
    assert.deepEqual(implicit.config.providerOptions.tls, { minVersion: 'TLSv1.2' });
    for (const host of ['mailpit', 'localhost', '127.0.0.1']) {
      const local = emailConfig({ SMTP_HOST: host, SMTP_PORT: '1025', EMAIL_FROM: 'a@example.com' })!;
      assert.equal(local.config.providerOptions.requireTLS, undefined, host);
      assert.equal(local.config.providerOptions.tls, undefined, host);
    }
  });
});
