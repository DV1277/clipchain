// Who a request is from when it arrives through the website (lib/ip.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, unique } from './helpers/app.ts';
import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER, trustWebsite } from '../src/lib/ip.ts';

const SECRET = 'proxy-secret-that-is-long-enough-0123456789';
// What arrives from the website's host: its own address, then Cloudflare's.
const WEBSITE = '76.76.21.9, 172.64.0.1';
const code = (res) => res.body.error?.code;
const says = (ip: string, secret = SECRET) => ({ 'X-Forwarded-For': WEBSITE, [PROXY_SECRET_HEADER]: secret, [CLIENT_IP_HEADER]: ip });

async function withApp(t, { secret = SECRET as string | null, ...options }: any = {}) {
  const h = await createHarness({ ...options, tweak: (config) => { config.proxySecret = secret; } });
  t.after(() => h.close());
  return h;
}
// 20 an hour per address.
const feedback = (h, headers) => h.api().post('/api/feedback').set(headers).send({});
const useUp = async (h, headers) => { for (let i = 0; i < 20; i++) await feedback(h, headers).expect(400); };

test('visitors who come through the website are limited one by one', async (t) => {
  const h = await withApp(t, { rateLimits: true });
  await useUp(h, says('203.0.113.9'));
  assert.equal(code(await feedback(h, says('203.0.113.9')).expect(429)), 'rate_limited');
  await feedback(h, says('203.0.113.10')).expect(400);
  await feedback(h, says('2001:db8::1')).expect(400);
  // Nothing but the keyed hash of an address is stored.
  const { rows } = await h.db.query('SELECT client_hash FROM request_limits');
  assert.equal(rows.length, 3);
  for (const row of rows) assert.match(row.client_hash, /^[0-9a-f]{64}$/);
});

test('without the secret a named address counts for nothing', async (t) => {
  const h = await withApp(t, { rateLimits: true });
  await useUp(h, { 'X-Forwarded-For': WEBSITE });
  // A new address each time, with no secret, a wrong one, or one that is nearly right.
  const forged = [
    { [CLIENT_IP_HEADER]: '1.1.1.1' },
    { [CLIENT_IP_HEADER]: '1.1.1.2', [PROXY_SECRET_HEADER]: 'guess' },
    { [CLIENT_IP_HEADER]: '1.1.1.3', [PROXY_SECRET_HEADER]: `${SECRET}x` },
    { [CLIENT_IP_HEADER]: '1.1.1.4', [PROXY_SECRET_HEADER]: SECRET.slice(0, -1) },
    { [CLIENT_IP_HEADER]: '1.1.1.5', [PROXY_SECRET_HEADER]: '' },
    // With the secret, but not an address.
    says('not an address'),
    says('1.1.1.6, 1.1.1.7'),
    says(''),
  ];
  for (const headers of forged) {
    assert.equal(code(await feedback(h, { 'X-Forwarded-For': WEBSITE, ...headers }).expect(429)), 'rate_limited', JSON.stringify(headers));
  }
});

test('with no secret set the headers are ignored, whatever they say', async (t) => {
  const h = await withApp(t, { rateLimits: true, secret: null });
  await useUp(h, { 'X-Forwarded-For': WEBSITE });
  for (const secret of ['', 'undefined', 'null', SECRET]) {
    await feedback(h, says('203.0.113.9', secret)).expect(429);
  }
});

test('the daily limits before sign-in are per visitor, not per website', async (t) => {
  const h = await withApp(t, { work: false, rateLimits: true });
  const score = async (ip) => {
    const bytes = Buffer.from(JSON.stringify(unique()));
    const made = await h.api().post('/api/uploads').set(says(ip)).send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
    const signedIn = { ...says(ip), Cookie: made.headers['set-cookie'][0].split(';')[0], Origin: 'http://localhost:3000' };
    await h.putPart(made.body.parts[0], bytes).expect(200);
    await h.api().post(`/api/uploads/${made.body.clipId}/complete`).set(signedIn).expect(200);
    return h.api().post(`/api/clips/${made.body.clipId}/score`).set(signedIn).send({ confirmed: true });
  };
  // Two new browsers a day from one address, and no more.
  for (const ip of ['203.0.113.1', '203.0.113.1', '203.0.113.2']) assert.equal((await score(ip)).status, 202, ip);
  assert.equal(code(await score('203.0.113.1')), 'sign_in_required');
});

test('the two headers are removed once read', () => {
  for (const secret of [SECRET, 'wrong', null]) {
    const req: any = { headers: { [PROXY_SECRET_HEADER]: SECRET, [CLIENT_IP_HEADER]: '203.0.113.9', host: 'x' } };
    let passed = false;
    trustWebsite(secret)(req, {}, () => { passed = true; });
    assert.deepEqual([passed, req.headers, req.ip], [true, { host: 'x' }, secret === SECRET ? '203.0.113.9' : undefined]);
  }
});
