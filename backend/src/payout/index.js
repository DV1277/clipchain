const { Connection, Keypair, PublicKey } = require('@solana/web3.js');
const bs58 = require('bs58').default || require('bs58');
const { createTreasuryDriver } = require('./treasury');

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

function getPayoutDriver(config, deps = {}) {
  const { payoutMode: mode, rpcUrl, treasurySecret, oracleSecret, programId } = config.solana;
  if (!['treasury', 'program'].includes(mode)) throw new Error(`PAYOUT_MODE must be treasury or program, got "${mode}"`);
  const connection = deps.connection || new Connection(rpcUrl, 'confirmed');

  if (mode === 'program') {
    if (!oracleSecret || !programId) {
      return unavailableDriver(mode, 'ORACLE_SECRET_KEY and BOUNTY_PROGRAM_ID are required for program payouts');
    }
    // Loaded here so that treasury mode never needs the Anchor client.
    const { createProgramDriver } = require('./program');
    const oracle = parseKeypair(oracleSecret, 'ORACLE_SECRET_KEY');
    return refuseMainnet(createProgramDriver({ connection, oracle, programId: new PublicKey(programId), config }), connection);
  }

  if (!treasurySecret) return unavailableDriver(mode, 'TREASURY_SECRET_KEY is not set');
  const treasury = parseKeypair(treasurySecret, 'TREASURY_SECRET_KEY');
  return refuseMainnet(createTreasuryDriver({ connection, treasury }), connection);
}

module.exports = { getPayoutDriver, parseKeypair };
