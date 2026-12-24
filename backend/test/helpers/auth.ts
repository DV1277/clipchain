// A browser with cookies, and the ways a person can sign in.
import assert from 'node:assert/strict';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import request from 'supertest';
import { formatSiwsMessage } from '../../../shared/account.ts';
import { createHarness, newWallet, stubLogger, unique } from './app.ts';

const ORIGIN = 'http://localhost:3000';

// Stands in for Google: the signature check is skipped, so no network and no
// real client is needed. Everything after it is Better Auth's own handling.
const fakeGoogle = { clientId: 'test-client', clientSecret: 'test-secret', verifyIdToken: async () => true };
const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const fakeIdToken = ({ sub, email, verified = true }) => [
  base64({ alg: 'RS256' }), base64({ sub, email, email_verified: verified, name: 'Test' }), 'signature',
].join('.');

async function createAuthHarness({ tweak = null, rateLimits = false, appOptions = {}, ...options }: any = {}) {
  const codes = new Map<string, string>();
  const logs: string[] = [];
  const h = await createHarness({
    ...options,
    rateLimits,
    tweak: (config) => {
      config.auth = { secret: 'test-secret-that-is-long-enough-0123456789', google: fakeGoogle };
      tweak?.(config);
    },
    appOptions: {
      emailSender: { sendCode: async (email, code) => { codes.set(email, code); } },
      logger: stubLogger({ error: (...args) => logs.push(args.join(' ')), warn() {} }),
      ...appOptions,
    },
  });

  const browser = () => {
    const agent: any = request.agent(h.app);
    agent.set('Origin', ORIGIN);
    return agent;
  };

  const sign = (message: string, wallet) => bs58.encode(nacl.sign.detached(Buffer.from(message, 'utf8'), wallet.secretKey));

  // A signed message for `wallet`. `change` edits the input before signing.
  async function siws(client, wallet, { purpose = 'sign-in', change = (input) => input } = {}) {
    const { body: input } = await client.post('/api/auth/siws/nonce').send({ purpose }).expect(200);
    const address = wallet.publicKey.toBase58();
    const message = formatSiwsMessage(change({ ...input, address }));
    return { address, message, signature: sign(message, wallet) };
  }

  const verify = (client, signed) => client.post('/api/auth/sign-in/siws').send(signed);
  const signInWallet = async (client, wallet = newWallet()) => {
    const { body } = await verify(client, await siws(client, wallet)).expect(200);
    assert.equal(body.status, 'signed_in');
    return { ...body, wallet };
  };

  const signInGoogle = (client, profile: { sub: string; email: string; verified?: boolean }) => client
    .post('/api/auth/sign-in/social')
    .send({ provider: 'google', idToken: { token: fakeIdToken(profile) } });

  async function signInEmail(client, email: string) {
    await client.post('/api/auth/email-otp/send-verification-otp').send({ email, type: 'sign-in' }).expect(200);
    await client.post('/api/auth/sign-in/email-otp').send({ email, otp: codes.get(email) }).expect(200);
  }

  const me = async (client) => (await client.get('/api/me').expect(200)).body;

  // Gives `userId` a scored clip, as the upload flow will: owned by the account,
  // with no wallet on it.
  async function ownClip(userId: string, spec = {}) {
    const clip = await h.submit(unique(spec), newWallet());
    await h.db.query('UPDATE clips SET user_id = $2, wallet_address = NULL WHERE id = $1', [clip.id, userId]);
    return clip;
  }

  // Uploads and submits through `client`, which keeps any cookie it is given.
  async function uploadWith(client) {
    const bytes = Buffer.from(JSON.stringify(unique()));
    const { body } = await client.post('/api/uploads').send({ contentType: 'video/mp4', size: bytes.length }).expect(201);
    await h.putPart(body.parts[0], bytes).expect(200);
    await client.post(`/api/uploads/${body.clipId}/complete`).expect(200);
    return body.clipId;
  }

  const rows = async (sql: string, params = []) => (await h.db.query(sql, params)).rows;

  return Object.assign(h, { codes, logs, browser, sign, siws, verify, signInWallet, signInGoogle, signInEmail, me, ownClip, uploadWith, rows });
}

const code = (res) => res.body.error?.code ?? res.body.code;

export { createAuthHarness, fakeGoogle, code, ORIGIN };
