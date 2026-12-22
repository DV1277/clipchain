const { PublicKey, SystemProgram, Transaction, TransactionInstruction } = require('@solana/web3.js');
const bs58 = require('bs58').default || require('bs58');

const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

// Pays bounties straight from a server-held wallet with SystemProgram.transfer.
function createTreasuryDriver({ connection, treasury }) {
  const balanceLamports = () => connection.getBalance(treasury.publicKey, 'confirmed');

  async function prepare({ clipHashHex, recipient, scoreX10, lamports }) {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    const tx = new Transaction({ feePayer: treasury.publicKey, blockhash, lastValidBlockHeight }).add(
      SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: new PublicKey(recipient), lamports }),
      // Two clips with the same score, sent to the same wallet within one
      // blockhash, would otherwise be the same transaction with the same
      // signature: one transfer for two claims. The clip hash keeps them apart
      // and lets anyone see which clip a payment was for.
      new TransactionInstruction({
        programId: MEMO_PROGRAM,
        keys: [],
        data: Buffer.from(`clipchain clip:${clipHashHex} score:${(scoreX10 / 10).toFixed(1)}`, 'utf8'),
      }),
    );

    const [balance, rentExempt, fee] = await Promise.all([
      balanceLamports(),
      connection.getMinimumBalanceForRentExemption(0),
      connection.getFeeForMessage(tx.compileMessage(), 'confirmed'),
    ]);
    if (balance - lamports - (fee.value ?? 5000) < rentExempt) {
      throw Object.assign(new Error('the treasury balance is too low'), { code: 'payout_unavailable' });
    }

    tx.sign(treasury);
    return { signature: bs58.encode(tx.signature), rawTransaction: tx.serialize(), lastValidBlockHeight };
  }

  // Only sends. The caller follows the result through status(). The RPC server
  // keeps resending until the blockhash expires.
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

  // "expired" allows a second payment, so it has to be certain:
  // 1. finalized blocks have passed the last height the transaction could land
  //    in, so it can no longer be added to any block;
  // 2. a lookup made after that still cannot find it;
  // 3. that lookup came from a server that had seen those blocks. Public RPC
  //    addresses hide many servers, and one of them may lag behind.
  async function status({ signature, lastValidBlockHeight }) {
    const first = await lookUp(signature);
    if (first.state !== 'missing') return first.state;

    const epoch = await connection.getEpochInfo('finalized');
    if (!(epoch.blockHeight > lastValidBlockHeight)) return 'pending';

    const second = await lookUp(signature);
    if (second.state !== 'missing') return second.state;
    return second.slot >= epoch.absoluteSlot ? 'expired' : 'pending';
  }

  return { mode: 'treasury', address: () => treasury.publicKey.toBase58(), balanceLamports, prepare, submit, status };
}

module.exports = { createTreasuryDriver };
