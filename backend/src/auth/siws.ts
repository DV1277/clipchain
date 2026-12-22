// Sign In With Solana: one-time nonces and the check of a signed message.
import { randomBytes, randomUUID, createHash } from 'crypto';
import nacl from 'tweetnacl';
import { PublicKey } from '@solana/web3.js';
import { formatSiwsMessage } from '../../../shared/account.ts';
import type { SiwsInput, SiwsPurpose } from '../../../shared/account.ts';
import { ApiError } from '../lib/errors.ts';
import { signatureBytes, wallet } from '../lib/validate.ts';
import { clearOldHits } from './limits.ts';

const NONCE_TTL_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STATEMENTS: Record<SiwsPurpose, string> = {
  'sign-in': 'Sign in to Clipchain. This costs nothing and cannot move your funds.',
  'add-wallet': 'Add this wallet to your Clipchain account. This costs nothing and cannot move your funds.',
};

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

// One-time values share Better Auth's verifications table, under our own
// prefixes. takeOnce removes and returns in one statement, so of any number of
// parallel requests exactly one gets the value.
async function putOnce(conn, identifier: string, value: object, expiresAt: Date, now: Date) {
  await conn.query(
    `INSERT INTO verifications (id, identifier, value, expires_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $5)`,
    [randomUUID(), identifier, JSON.stringify(value), expiresAt, now],
  );
}

async function readOnce(conn, identifier: string, now: Date) {
  const { rows } = await conn.query('SELECT value, expires_at FROM verifications WHERE identifier = $1', [identifier]);
  return rows[0] && rows[0].expires_at > now ? JSON.parse(rows[0].value) : null;
}

async function takeOnce(conn, identifier: string, now: Date) {
  const { rows } = await conn.query(
    'DELETE FROM verifications WHERE identifier = $1 AND expires_at > $2 RETURNING value', [identifier, now],
  );
  return rows[0] ? JSON.parse(rows[0].value) : null;
}

// Domain and URI come from FRONTEND_URL, never from the request, so a message
// signed for another site cannot be used here.
function createSiws({ db, config, clock }) {
  const site = new URL(config.frontendUrl);

  async function issue(purpose: SiwsPurpose, userId: string | null): Promise<SiwsInput> {
    const now = clock();
    const expiresAt = new Date(now.getTime() + NONCE_TTL_MS);
    const input: SiwsInput = {
      domain: site.host,
      statement: STATEMENTS[purpose],
      uri: site.origin,
      version: '1',
      chainId: config.solana.cluster,
      nonce: randomBytes(16).toString('hex'),
      issuedAt: now.toISOString(),
      expirationTime: expiresAt.toISOString(),
    };
    await db.query('DELETE FROM verifications WHERE expires_at < $1', [new Date(now.getTime() - DAY_MS)]);
    await clearOldHits(db, now);
    await putOnce(db, `siws:${input.nonce}`, { input, purpose, userId }, expiresAt, now);
    return input;
  }

  // Returns the wallet address, once every field and the signature are right.
  // The nonce is burned only then, so a bad request cannot waste a good one.
  async function verify(signed, purpose: SiwsPurpose, userId: string | null): Promise<string> {
    const { message } = signed || {};
    const address = wallet(signed?.address);
    const invalid = () => new ApiError(400, 'invalid_message', 'The signed message is not the one Clipchain asked for.');
    const expired = () => new ApiError(410, 'nonce_expired', 'This sign-in request has expired or was already used. Please try again.');
    if (typeof message !== 'string' || message.length > 1000) throw invalid();
    const nonce = /^Nonce: ([0-9a-f]{32})$/m.exec(message)?.[1];
    if (!nonce) throw invalid();

    const stored = await readOnce(db, `siws:${nonce}`, clock());
    if (!stored || stored.purpose !== purpose || (purpose === 'add-wallet' && stored.userId !== userId)) throw expired();

    // The whole text must match what we would have written, which checks the
    // domain, address, statement, URI, version, network, nonce and both times
    // at once. The two likeliest mistakes get their own code.
    const expected = formatSiwsMessage({ ...stored.input, address });
    if (message !== expected) {
      if (message.split('\n')[0] !== expected.split('\n')[0]) {
        throw new ApiError(400, 'wrong_domain', 'This message was signed for another website.');
      }
      const network = (text: string) => /^Chain ID: .*$/m.exec(text)?.[0];
      if (network(message) !== network(expected)) {
        throw new ApiError(400, 'wrong_network', `Switch your wallet to ${config.solana.cluster} and try again.`);
      }
      throw invalid();
    }
    const valid = nacl.sign.detached.verify(
      Buffer.from(expected, 'utf8'), signatureBytes(signed.signature) as Uint8Array, new PublicKey(address).toBytes(),
    );
    if (!valid) throw new ApiError(401, 'bad_signature', 'The signature does not match this wallet.');
    if (!await takeOnce(db, `siws:${nonce}`, clock())) throw expired();
    return address;
  }

  return { issue, verify };
}

export { createSiws, putOnce, takeOnce, sha256 };
