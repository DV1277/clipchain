// Who sent a clip, for the daily limits, in a form that outlives the account
// and says nothing about it: an HMAC with a random key kept in the database.
//
// Each clip records the key of the account that sent it. Deleting an account
// and signing in again gives a new id, so when an account is deleted its clips
// also get the key of every way it signed in (wallet, Google, Apple, email).
// The next account that signs in one of those ways is counted with them.
import { createHmac, randomBytes } from 'crypto';
import { isPlaceholderEmail } from './accounts.ts';

function createSubmitterKeys(db) {
  let saltPromise;
  const loadSalt = async (): Promise<string> => {
    await db.query(
      `INSERT INTO app_settings (key, value) VALUES ('submitter_salt', $1) ON CONFLICT (key) DO NOTHING`,
      [randomBytes(32).toString('hex')],
    );
    const { rows } = await db.query(`SELECT value FROM app_settings WHERE key = 'submitter_salt'`);
    return rows[0].value;
  };
  // Call salt() before opening a transaction: it uses the pool itself.
  const salt = () => (saltPromise ||= loadSalt().catch((err) => { saltPromise = undefined; throw err; }));

  const keyed = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex');

  return {
    async loader() {
      const secret = await salt();
      return {
        account: (userId: string) => keyed(secret, `user:${userId}`),
        // Every way the account signs in, read through `conn`.
        async signIns(conn, userId: string): Promise<string[]> {
          const values: string[] = [];
          const { rows: wallets } = await conn.query('SELECT address FROM wallets WHERE user_id = $1', [userId]);
          values.push(...wallets.map((row) => `wallet:${row.address}`));
          const { rows: accounts } = await conn.query('SELECT provider_id, account_id FROM accounts WHERE user_id = $1', [userId]);
          values.push(...accounts.map((row) => `${row.provider_id}:${row.account_id}`));
          const { rows: [user] } = await conn.query('SELECT email, email_verified FROM users WHERE id = $1', [userId]);
          if (user?.email_verified && !isPlaceholderEmail(user.email)) values.push(`email:${user.email.toLowerCase()}`);
          return values.map((value) => keyed(secret, value));
        },
      };
    },
  };
}

export { createSubmitterKeys };
