// A full passkey round trip with a software authenticator, so the passkey
// tables and the plugin's settings are exercised, not only listed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'crypto';
import { code, createAuthHarness, ORIGIN } from './helpers/auth.ts';

const sha256 = (data) => createHash('sha256').update(data).digest();
const b64 = (data) => Buffer.from(data).toString('base64url');
const uint = (value, bytes) => { const out = Buffer.alloc(bytes); out.writeUIntBE(value, 0, bytes); return out; };
// Just enough CBOR: text and byte strings.
const text = (value) => Buffer.concat([Buffer.from([0x60 + value.length]), Buffer.from(value)]);
const blob = (value) => Buffer.concat([Buffer.from([0x59]), uint(value.length, 2), value]);

function authenticator() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const id = randomBytes(32);
  const rpHash = sha256('localhost');
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const credential = (response) => ({ id: b64(id), rawId: b64(id), type: 'public-key', response, clientExtensionResults: {} });
  return {
    create(challenge, origin = ORIGIN) {
      const cose = Buffer.concat([
        Buffer.from('a5010203262001215820', 'hex'), Buffer.from(x, 'base64url'),
        Buffer.from('225820', 'hex'), Buffer.from(y, 'base64url'),
      ]);
      const authData = Buffer.concat([rpHash, Buffer.from([0x45]), uint(0, 4), Buffer.alloc(16), uint(id.length, 2), id, cose]);
      const attestation = Buffer.concat([
        Buffer.from([0xa3]), text('fmt'), text('none'), text('attStmt'), Buffer.from([0xa0]), text('authData'), blob(authData),
      ]);
      return credential({ clientDataJSON: b64(clientData('webauthn.create', challenge, origin)), attestationObject: b64(attestation), transports: ['internal'] });
    },
    get(challenge, origin = ORIGIN) {
      const authData = Buffer.concat([rpHash, Buffer.from([0x05]), uint(1, 4)]);
      const data = clientData('webauthn.get', challenge, origin);
      return credential({
        clientDataJSON: b64(data), authenticatorData: b64(authData),
        signature: b64(sign('sha256', Buffer.concat([authData, sha256(data)]), privateKey)),
      });
    },
  };
}

test('add a passkey, sign in with it, remove it', async (t) => {
  const h = await createAuthHarness();
  t.after(() => h.close());
  const client = h.browser();
  const { userId } = await h.signInWallet(client);
  const key = authenticator();

  const { body: options } = await client.get('/api/auth/passkey/generate-register-options').expect(200);
  assert.equal(options.rp.id, 'localhost');
  await client.post('/api/auth/passkey/verify-registration').send({ response: key.create(options.challenge), name: 'Laptop' }).expect(200);
  const methods = (await h.me(client)).methods;
  assert.deepEqual(methods.map((m) => m.kind), ['wallet', 'passkey']);
  assert.equal(methods[1].label, 'Laptop');

  const attempt = async (origin) => {
    const device = h.browser();
    const { body } = await device.get('/api/auth/passkey/generate-authenticate-options').expect(200);
    const res = await device.post('/api/auth/passkey/verify-authentication').send({ response: key.get(body.challenge, origin) });
    return { device, res };
  };
  assert.notEqual((await attempt('https://evil.example')).res.status, 200);

  // A temporary account that signs in with it hands over its clip.
  const temporary = h.browser();
  const clipId = await h.uploadWith(temporary);
  await h.rows('UPDATE clips SET user_id = $2 WHERE id = $1', [clipId, (await h.me(temporary)).user.id]);
  const { body } = await temporary.get('/api/auth/passkey/generate-authenticate-options').expect(200);
  await temporary.post('/api/auth/passkey/verify-authentication').send({ response: key.get(body.challenge) }).expect(200);
  assert.equal((await h.me(temporary)).user.id, userId);
  assert.equal((await h.rows('SELECT user_id FROM clips WHERE id = $1', [clipId]))[0].user_id, userId);

  // Removing another account's passkey does nothing.
  const other = h.browser();
  await h.signInWallet(other);
  assert.equal(code(await other.delete(`/api/me/methods/passkey/${methods[1].id}`).expect(404)), 'not_found');
  const removed = await client.delete(`/api/me/methods/passkey/${methods[1].id}`).expect(200);
  assert.deepEqual(removed.body.methods.map((m) => m.kind), ['wallet']);
  assert.notEqual((await attempt(ORIGIN)).res.status, 200);
});
