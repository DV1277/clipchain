// Shared by the scripts in this folder. They use the backend's installed
// packages and its program client, so there is one copy of each.

const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { parseArgs } = require('node:util');

const backend = path.join(__dirname, '../../backend');
const fromBackend = createRequire(path.join(backend, 'package.json'));
const { Connection, Keypair, LAMPORTS_PER_SOL, Transaction } = fromBackend('@solana/web3.js');
const { BN } = fromBackend('@anchor-lang/core');
const config = require(path.join(backend, 'src/config.ts')).default;
const idl = require(path.join(backend, 'src/payout/idl.json'));
const { programClient } = require(path.join(backend, 'src/payout/program.ts'));

const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';

const sol = (lamports) => `${Number(lamports) / LAMPORTS_PER_SOL} SOL`;

function loadKeypair(name) {
  const file = path.join(__dirname, '../../private/keys', `${name}.json`);
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, 'utf8'))));
}

// Every script takes --url, and none of them will talk to mainnet.
async function connect(options = {}) {
  const { values } = parseArgs({ options: { url: { type: 'string', default: config.solana.rpcUrl }, ...options } });
  const connection = new Connection(values.url, 'confirmed');
  if (await connection.getGenesisHash() === MAINNET_GENESIS) throw new Error('This RPC URL is mainnet. Clipchain is devnet only.');
  return { connection, values, client: programClient(config.solana.programId || idl.address) };
}

async function send(connection, instruction, signer) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: signer.publicKey, blockhash, lastValidBlockHeight }).add(instruction);
  tx.sign(signer);
  const signature = await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: 'confirmed' });
  for (;;) {
    const { value: [found] } = await connection.getSignatureStatuses([signature]);
    if (found?.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(found.err)}`);
    if (['confirmed', 'finalized'].includes(found?.confirmationStatus)) return signature;
    if (await connection.getBlockHeight('confirmed') > lastValidBlockHeight) throw new Error(`Transaction ${signature} expired. Run the script again.`);
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
}

function run(main) {
  main().then(() => process.exit(0), (error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { BN, LAMPORTS_PER_SOL, config, connect, loadKeypair, run, send, sol };
