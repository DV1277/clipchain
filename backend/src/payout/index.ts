import { randomBytes } from 'crypto';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { createTreasuryDriver } from './treasury.ts';
import { createProgramDriver } from './program.ts';

const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';

const unavailable = (message) => Object.assign(new Error(message), { code: 'payout_unavailable' });

// Accepts a JSON array (the Solana CLI format) or base58 (the wallet format).
// Errors never include the value.
function parseKeypair(secret, name) {
  let bytes;
  try {
    bytes = secret.trim().startsWith('[') ? Uint8Array.from(JSON.parse(secret)) : bs58.decode(secret.trim());
    return Keypair.fromSecretKey(bytes);
  } catch {
    throw new Error(`${name} is not a valid Solana secret key`);
  }
}

// Stands in when no key is configured, so the rest of the site still works.
function unavailableDriver(mode, reason) {
  const fail = async () => { throw unavailable(reason); };
  return { mode, address: () => null, balanceLamports: fail, prepare: fail, submit: fail, status: fail };
}

// The cluster name in config is only a label. This asks the RPC server which
// chain it serves, so a wrong SOLANA_RPC_URL cannot spend real money.
function refuseMainnet(driver, connection) {
  let checked = false;
  return {
    ...driver,
    async prepare(payment) {
      if (!checked) {
        if (await connection.getGenesisHash() === MAINNET_GENESIS) {
          throw unavailable('SOLANA_RPC_URL points at mainnet, which Clipchain does not support');
        }
        checked = true;
      }
      return driver.prepare(payment);
    },
  };
}

// PAYOUT_MODE=fake, for a developer's machine: claims complete with no key, no
// network and no money. It says "sent" and nothing is, so getPayoutDriver
// refuses it in production.
function createFakeDriver({ confirmAfterMs = 3000 } = {}) {
  // Signature to the time it was submitted, or null when only prepared.
  const sent = new Map<string, number | null>();
  return {
    mode: 'fake',
    address: () => 'FakePayoutNothingIsSent',
    balanceLamports: async () => 1_000_000_000,
    async prepare(_payment) {
      const signature = bs58.encode(randomBytes(64));
      sent.set(signature, null);
      return { signature, rawTransaction: null, lastValidBlockHeight: 0 };
    },
    async submit({ signature }) {
      sent.set(signature, Date.now());
    },
    // A signature from before a restart is unknown, so that claim can be retried.
    async status({ signature }) {
      if (!sent.has(signature)) return 'expired';
      const at = sent.get(signature);
      return at !== null && Date.now() - at >= confirmAfterMs ? 'confirmed' : 'pending';
    },
  };
}

function getPayoutDriver(config, deps: { connection?: Connection } = {}) {
  const { payoutMode: mode, rpcUrl, treasurySecret, oracleSecret, programId } = config.solana;
  if (mode === 'fake') {
    if (config.env === 'production') throw new Error('PAYOUT_MODE=fake sends nothing, so it is refused when NODE_ENV=production.');
    return createFakeDriver();
  }
  if (!['treasury', 'program'].includes(mode)) throw new Error(`PAYOUT_MODE must be treasury or program, got "${mode}"`);
  const connection = deps.connection || new Connection(rpcUrl, 'confirmed');

  if (mode === 'program') {
    if (!oracleSecret || !programId) {
      return unavailableDriver(mode, 'ORACLE_SECRET_KEY and BOUNTY_PROGRAM_ID are required for program payouts');
    }
    const oracle = parseKeypair(oracleSecret, 'ORACLE_SECRET_KEY');
    return refuseMainnet(createProgramDriver({ connection, oracle, programId: new PublicKey(programId), config }), connection);
  }

  if (!treasurySecret) return unavailableDriver(mode, 'TREASURY_SECRET_KEY is not set');
  const treasury = parseKeypair(treasurySecret, 'TREASURY_SECRET_KEY');
  return refuseMainnet(createTreasuryDriver({ connection, treasury }), connection);
}

export { getPayoutDriver, createFakeDriver, parseKeypair };
