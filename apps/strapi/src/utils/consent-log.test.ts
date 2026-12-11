import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { consentLogConfig, parseConsentRecord, retentionCutoff } from './consent-log.ts';

const valid = {
  id: 'Ab3_k9-ZzQ1x',
  version: 2,
  choices: { preferences: true, analytics: false, marketing: false },
  gpc: true,
  locale: 'fr',
};

describe('consentLogConfig', () => {
  it('is off by default, keeps no IP and keeps records 395 days', () => {
    const config = consentLogConfig({ APP_KEYS: 'a,b' });
    assert.equal(config.enabled, false);
    assert.equal(config.hashIp, false);
    assert.equal(config.retentionDays, 395);
    assert.deepEqual(config.rateLimit, { max: 20, window: 600 });
  });

  it('reads CONSENT_LOG, CONSENT_LOG_IP and the retention', () => {
    const config = consentLogConfig({ APP_KEYS: 'a', CONSENT_LOG: 'true', CONSENT_LOG_IP: 'hash', CONSENT_LOG_RETENTION_DAYS: '30' });
    assert.equal(config.enabled, true);
    assert.equal(config.hashIp, true);
    assert.equal(config.retentionDays, 30);
  });

  it('refuses an unknown CONSENT_LOG_IP', () => {
    assert.throws(() => consentLogConfig({ CONSENT_LOG_IP: 'raw' }), /CONSENT_LOG_IP/);
  });
});

describe('parseConsentRecord', () => {
  it('accepts a record', () => {
    assert.deepEqual(parseConsentRecord(valid), {
      consentId: 'Ab3_k9-ZzQ1x',
      policyVersion: 2,
      preferences: true,
      analytics: false,
      marketing: false,
      gpc: true,
      pageLocale: 'fr',
    });
  });

  it('refuses anything else', () => {
    for (const body of [
      null,
      [],
      { ...valid, id: 'short' },
      { ...valid, id: 'has spaces in it' },
      { ...valid, version: 0 },
      { ...valid, version: 1.5 },
      { ...valid, choices: { preferences: true, analytics: 'yes', marketing: false } },
      { ...valid, choices: undefined },
      { ...valid, gpc: 'true' },
      { ...valid, locale: '<script>' },
    ]) {
      assert.equal(parseConsentRecord(body), null, JSON.stringify(body));
    }
  });
});

describe('retentionCutoff', () => {
  it('is the date `days` ago, or null when records are kept', () => {
    const now = Date.UTC(2026, 0, 31);
    assert.equal(retentionCutoff(30, now)?.toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(retentionCutoff(0, now), null);
  });
});
