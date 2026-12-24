import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, SystemInstruction, Transaction } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { getPayoutDriver, parseKeypair } from '../src/payout/index.ts';

const treasury = Keypair.generate();
const solana = (extra: object = {}) => ({ solana: { payoutMode: 'treasury', rpcUrl: 'http://127.0.0.1:1', treasurySecret: bs58.encode(treasury.secretKey), ...extra } });
const payment = { clipHashHex: 'ab'.repeat(32), recipient: Keypair.generate().publicKey.toBase58(), scoreX10: 90, lamports: 81_000_000 };

// Only the calls the treasury driver makes.
function fakeConnection(overrides: object = {}) {
  return {
    getGenesisHash: async () => 'devnet',
    getLatestBlockhash: async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 500 }),
    getBalance: async () => 1_000_000_000,
    getMinimumBalanceForRentExemption: async () => 890_880,
    getFeeForMessage: async () => ({ value: 5000 }),
    getSignatureStatuses: async () => ({ context: { slot: 900 }, value: [null] }),
    getEpochInfo: async () => ({ blockHeight: 501, absoluteSlot: 900 }),
    ...overrides,
  } as unknown as Connection;
}

test('signs a real transfer for the exact amount without sending it', async () => {
  const driver = getPayoutDriver(solana(), { connection: fakeConnection() });
  const prepared = await driver.prepare(payment);
  const tx = Transaction.from(prepared.rawTransaction);
  assert.ok(tx.verifySignatures());
  assert.equal(bs58.encode(tx.signature), prepared.signature);
  const transfer = SystemInstruction.decodeTransfer(tx.instructions[0]);
  assert.equal(transfer.fromPubkey.toBase58(), driver.address());
  assert.equal(transfer.toPubkey.toBase58(), payment.recipient);
  assert.equal(Number(transfer.lamports), payment.lamports);
  assert.match(tx.instructions[1].data.toString(), new RegExp(payment.clipHashHex));
});

test('keeps the rent-exempt minimum plus the fee', async () => {
  const exact = payment.lamports + 890_880 + 5000;
  const withBalance = (balance) => getPayoutDriver(solana(), { connection: fakeConnection({ getBalance: async () => balance }) });
  await withBalance(exact).prepare(payment);
  await assert.rejects(withBalance(exact - 1).prepare(payment), { code: 'payout_unavailable' });
});

test('refuses to sign when the RPC server is on mainnet', async () => {
  const connection = fakeConnection({ getGenesisHash: async () => '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d' });
  await assert.rejects(getPayoutDriver(solana(), { connection }).prepare(payment), /mainnet/);
});

test('reports expiry only when it is certain', async () => {
  const query = { signature: 'x', lastValidBlockHeight: 500 };
  const status = (overrides?: object) => getPayoutDriver(solana(), { connection: fakeConnection(overrides) }).status(query);
  const found = (value) => ({ getSignatureStatuses: async () => ({ context: { slot: 900 }, value: [value] }) });

  assert.equal(await status(), 'expired');
  assert.equal(await status({ getEpochInfo: async () => ({ blockHeight: 500, absoluteSlot: 900 }) }), 'pending');
  // The lookup came from a server that is behind.
  assert.equal(await status({ getEpochInfo: async () => ({ blockHeight: 501, absoluteSlot: 901 }) }), 'pending');
  assert.equal(await status(found({ confirmationStatus: 'processed', err: null })), 'pending');
  assert.equal(await status(found({ confirmationStatus: 'confirmed', err: null })), 'confirmed');
  assert.equal(await status(found({ confirmationStatus: 'finalized', err: {} })), 'failed');
  // It landed between the two lookups.
  let calls = 0;
  const late = async () => ({ context: { slot: 900 }, value: [calls++ ? { confirmationStatus: 'confirmed', err: null } : null] });
  assert.equal(await status({ getSignatureStatuses: late }), 'confirmed');
});

test('works without a key and never prints a bad one', async () => {
  const driver = getPayoutDriver(solana({ treasurySecret: null }));
  assert.equal(driver.address(), null);
  await assert.rejects(driver.prepare(payment), { code: 'payout_unavailable' });
  assert.equal(parseKeypair(JSON.stringify([...treasury.secretKey]), 'X').publicKey.toBase58(), treasury.publicKey.toBase58());
  assert.throws(() => parseKeypair('secretvalue', 'X'), (err: Error) => !err.message.includes('secretvalue'));
});
