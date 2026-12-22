import test from 'node:test';
import assert from 'node:assert/strict';
import { code, createAuthHarness } from './helpers/auth.ts';

async function harness(t) {
  const h = await createAuthHarness({ work: false });
  t.after(() => h.close());
  return h;
}

const score = (client, id) => client.post(`/api/clips/${id}/score`).send({ confirmed: true });

test('before signing in, a browser scores one clip, then is asked to sign in', async (t) => {
  const h = await harness(t);
  const client = h.browser();
  await score(client, await h.uploadWith(client)).expect(202);
  const second = await h.uploadWith(client);
  assert.equal(code(await score(client, second).expect(403)), 'sign_in_required');

  // Signing in lifts it, and the waiting upload can be scored.
  await h.signInWallet(client);
  await score(client, second).expect(202);
});

test('new temporary accounts from one network address get two clips a day between them', async (t) => {
  const h = await harness(t);
  for (let i = 0; i < 2; i++) {
    const client = h.browser();
    await score(client, await h.uploadWith(client)).expect(202);
  }
  const third = h.browser();
  assert.equal(code(await score(third, await h.uploadWith(third)).expect(403)), 'sign_in_required');

  // A signed-in account on the same address is not held back by this.
  const signedIn = h.browser();
  await h.signInWallet(signedIn);
  await score(signedIn, await h.uploadWith(signedIn)).expect(202);
});
