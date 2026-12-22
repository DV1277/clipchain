// Anchor is CommonJS. Node 22 cannot read its named exports, so take the default.
import anchor, { type Idl } from '@anchor-lang/core';
import { type Connection, type Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { bountyLamports } from './formula.ts';
import idlJson from './idl.json' with { type: 'json' };

const { BorshAccountsCoder, BorshInstructionCoder } = anchor;

// The JSON's literal types are narrower than Anchor's Idl type, but it is the
// file `anchor build` wrote for this program.
const idl = idlJson as unknown as Idl;

const fail = (code, message) => Object.assign(new Error(message), { code });

// Program errors that mean something more specific than "payouts are down".
const API_CODES = { DailyCapReached: 'daily_cap_reached', RecipientNotWallet: 'not_eligible', ScoreBelowMinimum: 'not_eligible' };

// Addresses, instructions and account decoding for the clipchain_bounty
// program. The scripts in onchain/scripts use this too.
function programClient(programId) {
  const id = new PublicKey(programId);
  const instructions = new BorshInstructionCoder(idl);
  const accounts = new BorshAccountsCoder(idl);
  const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, id)[0];

  const fixed = {
    config: pda(Buffer.from('config')),
    vault: pda(Buffer.from('vault')),
    program: id,
    system_program: SystemProgram.programId,
  };

  // Account order and the signer and writable flags come from the IDL.
  function instruction(name, args, addresses) {
    const spec = idl.instructions.find((ix) => ix.name === name);
    const known = { ...fixed, ...addresses };
    return new TransactionInstruction({
      programId: id,
      keys: spec.accounts.map((account: { name: string; signer?: boolean; writable?: boolean }) => ({
        pubkey: known[account.name],
        isSigner: Boolean(account.signer),
        isWritable: Boolean(account.writable),
      })),
      data: instructions.encode(name, args),
    });
  }

  return {
    id,
    configAddress: fixed.config,
    vaultAddress: fixed.vault,
    claimAddress: (clipHash) => pda(Buffer.from('claim'), clipHash),
    instruction,
    decodeConfig: (data) => accounts.decode('Config', data),
    decodeClaim: (data) => accounts.decode('Claim', data),
    claimDiscriminator: () => accounts.accountDiscriminator('Claim'),
  };
}

// Turns a failed simulation into an error with one of the API's error codes.
function simulationError(err) {
  const custom = err?.InstructionError?.[1]?.Custom;
  const known = idl.errors.find((e) => e.code === custom);
  if (known) return fail(API_CODES[known.name] || 'payout_unavailable', known.msg);
  return fail('payout_unavailable', `the payout would fail: ${JSON.stringify(err)}`);
}

// Pays bounties through the on-chain program. The oracle signs and pays the fee
// and the claim account's rent; the bounty itself comes from the vault.
function createProgramDriver({ connection, oracle, programId }: { connection: Connection; oracle: Keypair; programId: PublicKey; config?: unknown }) {
  const client = programClient(programId);

  const balanceLamports = () => connection.getBalance(client.vaultAddress, 'confirmed');

  async function prepare({ clipHashHex, recipient, scoreX10, lamports }) {
    if (!/^[0-9a-f]{64}$/i.test(clipHashHex)) throw fail('payout_unavailable', 'the clip hash is not a SHA-256 hash');
    const clipHash = Buffer.from(clipHashHex, 'hex');
    const claim = client.claimAddress(clipHash);

    const [[configAccount, claimAccount], { blockhash, lastValidBlockHeight }] = await Promise.all([
      connection.getMultipleAccountsInfo([client.configAddress, claim], 'confirmed'),
      connection.getLatestBlockhash('confirmed'),
    ]);
    if (!configAccount?.owner.equals(client.id)) throw fail('payout_unavailable', 'the bounty program is not set up on this cluster');
    if (claimAccount?.owner.equals(client.id)) throw fail('already_claimed', 'the program has already paid this clip');

    // The program decides the amount. Refuse if it differs from the amount the
    // user was shown and signed for.
    const onChain = client.decodeConfig(configAccount.data);
    const quote = bountyLamports(scoreX10, {
      coefficientLamports: onChain.coefficient_lamports.toString(),
      minScoreX10: onChain.min_score_x10,
      maxPayoutLamports: onChain.max_payout_lamports.toString(),
    });
    if (quote !== Number(lamports)) {
      throw fail('payout_unavailable', `the program would pay ${quote} lamports, not ${lamports}: run onchain/scripts/setup-devnet.js to sync its settings`);
    }

    const tx = new VersionedTransaction(new TransactionMessage({
      payerKey: oracle.publicKey,
      recentBlockhash: blockhash,
      instructions: [client.instruction(
        'pay_bounty',
        { clip_hash: [...clipHash], score_x10: scoreX10 },
        { oracle: oracle.publicKey, claim, recipient: new PublicKey(recipient) },
      )],
    }).compileToLegacyMessage());
    tx.sign([oracle]);

    // Catches a paused program, an empty vault, the daily cap and an oracle
    // without SOL before the caller records a signature.
    const { value } = await connection.simulateTransaction(tx, { commitment: 'confirmed', sigVerify: true });
    if (value.err) throw simulationError(value.err);

    return { signature: bs58.encode(tx.signatures[0]), rawTransaction: Buffer.from(tx.serialize()), lastValidBlockHeight };
  }

  async function submit({ rawTransaction }) {
    await connection.sendRawTransaction(rawTransaction, { preflightCommitment: 'confirmed' });
  }

  async function lookUp(signature) {
    const { context, value } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const found = value[0];
    const settled = found && ['confirmed', 'finalized'].includes(found.confirmationStatus);
    if (settled) return { slot: context.slot, state: found.err ? 'failed' : 'confirmed' };
    return { slot: context.slot, state: found ? 'pending' : 'missing' };
  }

  // Same rules as the treasury driver: "expired" needs finalized blocks past the
  // last valid height, then a second lookup from a server that has seen them.
  // Here a wrong answer still could not pay twice: the program would refuse.
  async function status({ signature, lastValidBlockHeight }) {
    const first = await lookUp(signature);
    if (first.state !== 'missing') return first.state;

    const epoch = await connection.getEpochInfo('finalized');
    if (!(epoch.blockHeight > lastValidBlockHeight)) return 'pending';

    const second = await lookUp(signature);
    if (second.state !== 'missing') return second.state;
    return second.slot >= epoch.absoluteSlot ? 'expired' : 'pending';
  }

  return { mode: 'program', address: () => client.vaultAddress.toBase58(), balanceLamports, prepare, submit, status };
}

export { createProgramDriver, programClient };
