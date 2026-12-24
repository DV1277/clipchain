// Runs the real program on a local validator with throwaway keys.
// Needs solana-test-validator on PATH and a build in onchain/target.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import anchor from '@anchor-lang/core';
import { bountyLamports } from '../src/payout/formula.ts';
import idl from '../src/payout/idl.json' with { type: 'json' };
import { createProgramDriver, programClient } from '../src/payout/program.ts';
import type { AddressInfo } from 'node:net';

const { BN } = anchor;

const PROGRAM_SO = path.join(import.meta.dirname, '../../onchain/target/deploy/clipchain_bounty.so');
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const bounty = { coefficientLamports: 1_000_000, minScoreX10: 60, maxPayoutLamports: 100_000_000, dailyCapLamports: 150_000_000 };

function skipReason() {
  try {
    execFileSync('solana-test-validator', ['--version'], { stdio: 'ignore' });
  } catch {
    return 'solana-test-validator is not on PATH (see onchain/README.md)';
  }
  return fs.existsSync(PROGRAM_SO) ? false : 'the program is not built: run `anchor build` in onchain/';
}

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().on('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = server.address() as AddressInfo;
    server.close(() => resolve(port));
  });
});

const clipHashHex = () => createHash('sha256').update(randomBytes(32)).digest('hex');
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

describe('program payouts on a local validator', { skip: skipReason() }, () => {
  const programId = new PublicKey(idl.address);
  const client = programClient(programId);
  const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER);
  const admin = Keypair.generate();
  const oracle = Keypair.generate();
  const ledger = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-ledger-'));
  let validator;
  let connection;
  let driver;

  // Polls instead of using sendAndConfirmTransaction, whose websocket keeps
  // reconnecting after the validator stops and stops the test run from ending.
  async function send(ix, signer) {
    const { blockhash } = await connection.getLatestBlockhash('confirmed');
    const tx = new Transaction({ feePayer: signer.publicKey, recentBlockhash: blockhash }).add(ix);
    tx.sign(signer);
    const signature = await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: 'confirmed' });
    for (let i = 0; i < 60; i++) {
      const { value: [found] } = await connection.getSignatureStatuses([signature]);
      if (found?.err) throw new Error(JSON.stringify(found.err));
      if (['confirmed', 'finalized'].includes(found?.confirmationStatus)) return;
      await sleep(500);
    }
    throw new Error('the transaction was not confirmed within 30 seconds');
  }
  const params = (overrides = {}) => {
    const b = { ...bounty, ...overrides };
    return {
      params: {
        oracle: oracle.publicKey,
        coefficient_lamports: new BN(b.coefficientLamports),
        min_score_x10: b.minScoreX10,
        max_payout_lamports: new BN(b.maxPayoutLamports),
        daily_cap_lamports: new BN(b.dailyCapLamports),
      },
    };
  };
  const payment = (scoreX10, recipient = Keypair.generate().publicKey) => ({
    clipHashHex: clipHashHex(), recipient: recipient.toBase58(), scoreX10, lamports: bountyLamports(scoreX10, bounty),
  });
  async function settle(prepared) {
    for (let i = 0; i < 60; i++) {
      const state = await driver.status(prepared);
      if (state !== 'pending') return state;
      await sleep(500);
    }
    throw new Error('the payout did not settle within 30 seconds');
  }

  before(async () => {
    const [rpcPort, faucetPort] = [await freePort(), await freePort()];
    validator = spawn('solana-test-validator', [
      '--ledger', ledger, '--reset', '--quiet', '--bind-address', '127.0.0.1',
      '--rpc-port', String(rpcPort), '--faucet-port', String(faucetPort),
      '--mint', admin.publicKey.toBase58(),
      '--upgradeable-program', programId.toBase58(), PROGRAM_SO, admin.publicKey.toBase58(),
    ], { stdio: 'ignore' });

    connection = new Connection(`http://127.0.0.1:${rpcPort}`, 'confirmed');
    for (let i = 0; ; i++) {
      try {
        if (await connection.getBlockHeight('confirmed') > 1) break;
      } catch { /* still starting */ }
      if (i > 120 || validator.exitCode !== null) throw new Error('solana-test-validator did not start');
      await sleep(500);
    }
    driver = createProgramDriver({ connection, oracle, programId });
  });

  after(async () => {
    if (validator && validator.exitCode === null) {
      const closed = new Promise((resolve) => { validator.once('exit', resolve); });
      validator.kill();
      await closed;
    }
    fs.rmSync(ledger, { recursive: true, force: true });
  });

  it('refuses to prepare a payout before the program is set up', async () => {
    await assert.rejects(driver.prepare(payment(90)), { code: 'payout_unavailable', message: /not set up/ });
  });

  it('lets only the upgrade authority initialize', async () => {
    const transfer = SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: oracle.publicKey, lamports: LAMPORTS_PER_SOL });
    await send(transfer, admin);
    const init = (key) => client.instruction('initialize', params(), { admin: key, program_data: programData });
    await assert.rejects(send(init(oracle.publicKey), oracle), /NotUpgradeAuthority/);
    await send(init(admin.publicKey), admin);
  });

  it('refuses while the vault is empty', async () => {
    await assert.rejects(driver.prepare(payment(90)), { code: 'payout_unavailable', message: /vault/ });
  });

  it('pays the exact amount, then refuses the same clip', async () => {
    await send(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: client.vaultAddress, lamports: LAMPORTS_PER_SOL }), admin);
    const pay = payment(90);
    const prepared = await driver.prepare(pay);
    assert.equal(await connection.getBalance(new PublicKey(pay.recipient)), 0, 'prepare must not send anything');

    // A second, different transaction for the same clip, signed before the
    // first one lands: the race the program has to win on its own.
    const rival = await driver.prepare({ ...pay, recipient: Keypair.generate().publicKey.toBase58() });

    await driver.submit(prepared);
    assert.equal(await settle(prepared), 'confirmed');
    assert.equal(await connection.getBalance(new PublicKey(pay.recipient)), 81_000_000);
    assert.equal(await driver.balanceLamports(), LAMPORTS_PER_SOL - 81_000_000);

    const claim = client.decodeClaim((await connection.getAccountInfo(client.claimAddress(Buffer.from(pay.clipHashHex, 'hex')))).data);
    assert.equal(claim.recipient.toBase58(), pay.recipient);
    assert.equal(claim.lamports.toNumber(), 81_000_000);
    assert.equal(claim.score_x10, 90);

    await connection.sendRawTransaction(rival.rawTransaction, { skipPreflight: true });
    assert.equal(await settle(rival), 'failed');
    await assert.rejects(driver.prepare(pay), { code: 'already_claimed' });
    assert.equal(await driver.balanceLamports(), LAMPORTS_PER_SOL - 81_000_000);
  });

  it('reports the daily cap', async () => {
    await assert.rejects(driver.prepare(payment(90)), { code: 'daily_cap_reached' });
  });

  it('refuses an amount that differs from what the program would pay', async () => {
    await assert.rejects(driver.prepare({ ...payment(60), lamports: 1 }), { code: 'payout_unavailable', message: /would pay 36000000/ });
  });

  it('refuses a recipient that is not a wallet', async () => {
    await assert.rejects(driver.prepare(payment(60, client.vaultAddress)), { code: 'not_eligible' });
  });

  it('refuses while paused', async () => {
    const pause = (paused) => client.instruction('set_paused', { paused }, { admin: admin.publicKey });
    await send(pause(true), admin);
    await assert.rejects(driver.prepare(payment(60)), { code: 'payout_unavailable', message: /paused/ });
    await send(pause(false), admin);
    await driver.prepare(payment(60));
  });
});
