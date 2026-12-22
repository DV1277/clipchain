import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDriver, getPayoutDriver } from '../src/payout/index.ts';
import { createAuthHarness } from './helpers/auth.ts';

const config = (env: string) => ({ env, solana: { payoutMode: 'fake', cluster: 'devnet' } });

test('PAYOUT_MODE=fake is refused in production', () => {
  assert.equal(getPayoutDriver(config('development')).mode, 'fake');
  assert.throws(() => getPayoutDriver(config('production')), /refused when NODE_ENV=production/);
});

test('a fake payment is pending until it has been sent and a moment has passed', async () => {
  const driver = createFakeDriver({ confirmAfterMs: 0 });
  const { signature } = await driver.prepare({});
  assert.equal(await driver.status({ signature }), 'pending');
  await driver.submit({ signature });
  assert.equal(await driver.status({ signature }), 'confirmed');
  // From before a restart: expired, so the owner can claim again.
  assert.equal(await driver.status({ signature: 'unknown' }), 'expired');
});

test('a claim completes against the fake driver', async (t) => {
  const h = await createAuthHarness({ appOptions: { payoutDriver: createFakeDriver({ confirmAfterMs: 0 }) } });
  t.after(() => h.close());
  const client = h.browser();
  const { userId, wallet } = await h.signInWallet(client);
  const clip = await h.ownClip(userId);
  const { body } = await client.post(`/api/clips/${clip.id}/claim`).send({ walletAddress: wallet.publicKey.toBase58() }).expect(200);
  assert.equal(body.claim.status, 'confirmed');
});
