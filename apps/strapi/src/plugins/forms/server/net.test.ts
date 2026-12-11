import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import { deliveryError, isBlockedAddress, postWebhook, webhookUrlProblem } from './net.ts';

describe('webhook addresses', () => {
  it('blocks loopback, private, link-local, CGNAT, metadata and reserved addresses', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.16.5.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', 'fd00:ec2::254', 'fc00::1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1']) {
      assert.equal(isBlockedAddress(address), true, address);
    }
    for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(isBlockedAddress(address), false, address);
    assert.equal(isBlockedAddress('not an address'), true);
  });

  it('saves https URLs on port 443 to public hosts only (anything local in development)', () => {
    assert.equal(webhookUrlProblem('https://hooks.example.com/x'), null);
    assert.equal(webhookUrlProblem('https://hooks.example.com:443/x'), null);
    assert.equal(webhookUrlProblem('https://hooks.example.com:8443/x'), 'must use the https port (443)');
    assert.equal(webhookUrlProblem('http://hooks.example.com/x'), 'must be an https URL');
    assert.equal(webhookUrlProblem('http://localhost:9000/x'), 'must be an https URL');
    for (const url of ['https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://169.254.169.254/latest', 'https://10.0.0.5/x', 'https://db.internal/x', 'https://router/x']) {
      assert.equal(webhookUrlProblem(url), 'must point to a public address', url);
    }
    assert.equal(webhookUrlProblem('https://user:pw@hooks.example.com'), 'must not carry credentials');
    assert.equal(webhookUrlProblem('nope'), 'is not a URL');
    assert.equal(webhookUrlProblem('ftp://hooks.example.com/x'), 'must be an https URL');
    assert.equal(webhookUrlProblem('http://localhost:9000/x', { allowPrivate: true }), null);
    assert.equal(webhookUrlProblem('https://user:pw@localhost', { allowPrivate: true }), 'must not carry credentials');
  });

  it('describes failures without internal details', () => {
    assert.equal(deliveryError(Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' })), 'Connection failed');
    assert.equal(deliveryError(Object.assign(new Error('x'), { name: 'TimeoutError' })), 'No answer in time');
  });
});

describe('postWebhook', () => {
  let server: http.Server;
  let port = 0;
  let hits = 0;
  before(async () => {
    server = http.createServer((_req, res) => {
      hits += 1;
      res.writeHead(204).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    port = (server.address() as AddressInfo).port;
  });
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('connects to private addresses only when allowed', async () => {
    assert.equal(await postWebhook(`http://127.0.0.1:${port}/`, {}, '{}', { allowPrivate: true, timeoutMs: 2000 }), 204);
    await assert.rejects(postWebhook(`https://127.0.0.1/`, {}, '{}', { allowPrivate: false, timeoutMs: 2000 }), { code: 'EBLOCKED' });
    assert.equal(hits, 1);
  });

  it('checks the addresses a public-looking name resolves to, and connects to those (no second lookup)', async () => {
    let lookups = 0;
    // A name that resolves to loopback (DNS rebinding, or a record pointing inside).
    const rebinding = ((_host: string, _options: unknown, callback: (error: null, addresses: Array<{ address: string; family: number }>) => void) => {
      lookups += 1;
      callback(null, [{ address: '127.0.0.1', family: 4 }]);
    }) as never;
    await assert.rejects(postWebhook('https://hooks.example.com/x', {}, '{}', { allowPrivate: false, timeoutMs: 2000, resolve: rebinding }), { code: 'EBLOCKED' });
    assert.equal(lookups, 1);
    assert.equal(hits, 1, 'nothing reached the local server');
  });
});
