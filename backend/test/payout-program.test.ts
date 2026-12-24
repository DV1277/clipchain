import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import idl from '../src/payout/idl.json' with { type: 'json' };
import { createProgramDriver, programClient } from '../src/payout/program.ts';

const programId = new PublicKey(idl.address);

test('pay_bounty is built with the accounts in IDL order and carries no amount', () => {
  const client = programClient(programId);
  const clipHash = Buffer.alloc(32, 7);
  const oracle = Keypair.generate().publicKey;
  const recipient = Keypair.generate().publicKey;
  const claim = client.claimAddress(clipHash);
  const ix = client.instruction('pay_bounty', { clip_hash: [...clipHash], score_x10: 90 }, { oracle, claim, recipient });

  // Key, signs, writable.
  const accounts: [PublicKey, boolean, boolean][] = [
    [oracle, true, true],
    [client.configAddress, false, true],
    [client.vaultAddress, false, true],
    [claim, false, true],
    [recipient, false, true],
    [SystemProgram.programId, false, false],
  ];
  assert.deepEqual(
    ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]),
    accounts.map(([key, ...flags]) => [key.toBase58(), ...flags]),
  );
  // 8-byte discriminator, 32-byte hash, 1-byte score. Nothing else.
  assert.equal(ix.data.length, 41);
  assert.deepEqual(ix.data.subarray(8, 40), clipHash);
  assert.equal(ix.data[40], 90);
});

test('the driver reports the vault as its address', () => {
  const driver = createProgramDriver({ connection: {} as Connection, oracle: Keypair.generate(), programId });
  assert.equal(driver.mode, 'program');
  assert.equal(driver.address(), programClient(programId).vaultAddress.toBase58());
});

// A connection that answers signature lookups and epoch queries from a script.
function statusWith({ statuses, blockHeight = 0, absoluteSlot = 500, contextSlot = 600 }) {
  const queue = [...statuses];
  const connection = {
    getSignatureStatuses: async () => ({ context: { slot: contextSlot }, value: [queue.shift() ?? null] }),
    getEpochInfo: async () => ({ blockHeight, absoluteSlot }),
  } as unknown as Connection;
  const driver = createProgramDriver({ connection, oracle: Keypair.generate(), programId });
  return driver.status({ signature: 'sig', lastValidBlockHeight: 100 });
}

test('status only says "expired" when the transaction can no longer land', async () => {
  const confirmed = { confirmationStatus: 'confirmed', err: null };
  assert.equal(await statusWith({ statuses: [confirmed] }), 'confirmed');
  assert.equal(await statusWith({ statuses: [{ confirmationStatus: 'finalized', err: {} }] }), 'failed');
  assert.equal(await statusWith({ statuses: [{ confirmationStatus: 'processed', err: null }] }), 'pending');
  assert.equal(await statusWith({ statuses: [null], blockHeight: 100 }), 'pending');
  assert.equal(await statusWith({ statuses: [null, null], blockHeight: 101 }), 'expired');
  assert.equal(await statusWith({ statuses: [null, confirmed], blockHeight: 101 }), 'confirmed');
  assert.equal(await statusWith({ statuses: [null, null], blockHeight: 101, contextSlot: 400 }), 'pending');
});
