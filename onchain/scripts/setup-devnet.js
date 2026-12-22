// Creates or updates the on-chain config from backend/src/config.ts, then tops
// up the vault and the oracle. Safe to run again: it only changes what differs.
//
//   node onchain/scripts/setup-devnet.js [--url URL] [--vault-sol 1]
//        [--oracle-sol 0.05] [--funder admin|treasury]

const { createRequire } = require('node:module');
const path = require('node:path');
const { BN, LAMPORTS_PER_SOL, config, connect, loadKeypair, run, send, sol } = require('./lib');

const { PublicKey, SystemProgram } = createRequire(path.join(__dirname, '../../backend/package.json'))('@solana/web3.js');
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');

function toLamports(value, name) {
  const lamports = Math.round(Number(value) * LAMPORTS_PER_SOL);
  if (!Number.isSafeInteger(lamports) || lamports < 0) throw new Error(`--${name} must be an amount of SOL`);
  return lamports;
}

async function topUp(connection, { label, address, target, funder }) {
  const balance = await connection.getBalance(address, 'confirmed');
  if (balance >= target) {
    console.log(`${label} ${address.toBase58()} already holds ${sol(balance)}`);
    return;
  }
  const lamports = target - balance;
  await send(connection, SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: address, lamports }), funder);
  console.log(`${label} ${address.toBase58()} topped up by ${sol(lamports)} to ${sol(target)}`);
}

run(async () => {
  const { connection, values, client } = await connect({
    'vault-sol': { type: 'string', default: '1' },
    'oracle-sol': { type: 'string', default: '0.05' },
    funder: { type: 'string', default: 'admin' },
  });
  if (!['admin', 'treasury'].includes(values.funder)) throw new Error('--funder must be admin or treasury');
  const vaultTarget = toLamports(values['vault-sol'], 'vault-sol');
  const oracleTarget = toLamports(values['oracle-sol'], 'oracle-sol');
  const admin = loadKeypair('admin');
  const oracle = loadKeypair('oracle').publicKey;

  const [program, configAccount] = await connection.getMultipleAccountsInfo([client.id, client.configAddress]);
  if (!program?.executable) throw new Error(`Program ${client.id.toBase58()} is not deployed on this cluster. See onchain/README.md.`);

  const { coefficientLamports, minScoreX10, maxPayoutLamports, dailyCapLamports } = config.bounty;
  const params = {
    oracle,
    coefficient_lamports: new BN(coefficientLamports),
    min_score_x10: minScoreX10,
    max_payout_lamports: new BN(maxPayoutLamports),
    daily_cap_lamports: new BN(dailyCapLamports),
  };

  if (!configAccount) {
    const [programData] = PublicKey.findProgramAddressSync([client.id.toBuffer()], LOADER);
    await send(connection, client.instruction('initialize', { params }, { admin: admin.publicKey, program_data: programData }), admin);
    console.log(`Config ${client.configAddress.toBase58()} created`);
  } else {
    const current = client.decodeConfig(configAccount.data);
    if (!current.admin.equals(admin.publicKey)) throw new Error(`The config belongs to another admin: ${current.admin.toBase58()}`);
    const changed = Object.keys(params).filter((key) => current[key].toString() !== params[key].toString());
    if (changed.length) {
      await send(connection, client.instruction('update_config', { params }, { admin: admin.publicKey }), admin);
      console.log(`Config updated: ${changed.join(', ')}`);
    } else {
      console.log('Config already matches the backend settings');
    }
    if (current.paused) console.log('Note: payouts are paused');
  }

  const funder = loadKeypair(values.funder);
  await topUp(connection, { label: 'Oracle', address: oracle, target: oracleTarget, funder });
  await topUp(connection, { label: 'Vault', address: client.vaultAddress, target: vaultTarget, funder });
});
