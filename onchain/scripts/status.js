// Prints the on-chain config, the balances and the latest claims.
//
//   node onchain/scripts/status.js [--url URL] [--limit 10]

const { connect, run, sol } = require('./lib');

run(async () => {
  const { connection, values, client } = await connect({ limit: { type: 'string', default: '10' } });
  console.log(`Program  ${client.id.toBase58()}`);
  const [program, configAccount] = await connection.getMultipleAccountsInfo([client.id, client.configAddress]);
  if (!program?.executable) return console.log('Not deployed on this cluster');
  if (!configAccount) return console.log('Deployed, but not initialized: run setup-devnet.js');

  const c = client.decodeConfig(configAccount.data);
  const [vault, oracle] = await Promise.all([connection.getBalance(client.vaultAddress), connection.getBalance(c.oracle)]);
  const today = Math.floor(Date.now() / 86_400_000);
  console.log(`Config   ${client.configAddress.toBase58()}
  admin        ${c.admin.toBase58()}
  oracle       ${c.oracle.toBase58()} (${sol(oracle)})
  paused       ${c.paused}
  coefficient  ${sol(c.coefficient_lamports)}
  min score    ${c.min_score_x10 / 10}
  max payout   ${sol(c.max_payout_lamports)}
  daily cap    ${sol(c.daily_cap_lamports)}
  paid today   ${sol(c.day.toNumber() === today ? c.paid_today_lamports : 0)}
Vault    ${client.vaultAddress.toBase58()} (${sol(vault)})`);

  const accounts = await connection.getProgramAccounts(client.id, {
    filters: [{ memcmp: { offset: 0, bytes: client.claimDiscriminator().toString('base64'), encoding: 'base64' } }],
  });
  const claims = accounts
    .map(({ pubkey, account }) => ({ address: pubkey.toBase58(), ...client.decodeClaim(account.data) }))
    .sort((a, b) => b.paid_at.cmp(a.paid_at));
  console.log(`Claims   ${claims.length} in total`);
  for (const claim of claims.slice(0, Number(values.limit))) {
    const when = new Date(claim.paid_at.toNumber() * 1000).toISOString();
    console.log(`  ${when}  score ${(claim.score_x10 / 10).toFixed(1)}  ${sol(claim.lamports)} to ${claim.recipient.toBase58()}  (claim ${claim.address})`);
  }
});
