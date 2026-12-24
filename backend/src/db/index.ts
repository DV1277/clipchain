import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

// One small interface over two databases:
//   query(text, params) -> { rows }
//   transaction(async (tx) => ...)   tx has the same query()
//   exec(sql)                        several statements, no params
//   close()
//
// Two rules for callers:
// - Pass jsonb values through JSON.stringify. node-postgres turns a JS array
//   into a Postgres array, which is not valid jsonb.
// - Inside transaction() use only `tx`. PGlite has a single connection, so
//   calling the outer query() there waits for itself forever.

const INT8_OID = 20;

// Our bigint columns (lamports, sizes, block heights) stay far below 2^53, so
// plain numbers are safe and match what PGlite returns.
const parseInt8 = (value) => Number(value);

function postgresOptions(databaseUrl) {
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');
  // Let the ssl option below decide: an sslmode left in the URL overrides it.
  url.searchParams.delete('sslmode');

  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !url.hostname.includes('.');
  let ssl = isLocal ? false : { rejectUnauthorized: true };
  if (sslmode === 'disable') ssl = false;
  if (sslmode === 'no-verify') ssl = { rejectUnauthorized: false };
  return { connectionString: url.toString(), ssl, max: 10 };
}

function openPostgres(databaseUrl: string, logger: Pick<Console, 'error'> = console) {
  const { Pool, types } = pg;
  const pool = new Pool({
    ...postgresOptions(databaseUrl),
    types: {
      getTypeParser: (oid, format) => (oid === INT8_OID ? parseInt8 : types.getTypeParser(oid, format)),
    },
  });
  // Hosted databases drop idle connections. Without a listener that is fatal.
  pool.on('error', (err) => logger.error('[db] idle connection error:', err.message));

  return {
    kind: 'postgres',
    query: (text, params?) => pool.query(text, params),
    exec: (sql) => pool.query(sql),
    async transaction(fn) {
      const client = await pool.connect();
      let broken;
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (text, params?) => client.query(text, params),
          exec: (sql) => client.query(sql),
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch((rollbackErr) => { broken = rollbackErr; });
        throw err;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

async function openPglite(dataDir) {
  if (dataDir) fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pg = await PGlite.create({ dataDir, parsers: { [INT8_OID]: parseInt8 } });
  return {
    kind: 'pglite',
    query: (text, params?) => pg.query(text, params),
    exec: (sql) => pg.exec(sql),
    transaction: (fn) => pg.transaction(fn),
    close: () => pg.close(),
  };
}

// With neither option set the database lives in memory, which is what tests use.
async function openDatabase({ databaseUrl, pgliteDir, logger }: { databaseUrl?: string | null; pgliteDir?: string | null; logger?: Pick<Console, 'error'> } = {}) {
  return databaseUrl ? openPostgres(databaseUrl, logger) : openPglite(pgliteDir);
}

// Serialises a kind of work across every server process. Released when the
// transaction ends.
const LOCKS = { migrations: 7301, submissions: 7302, results: 7303, claims: 7304 };
const lock = (tx, name) => tx.query('SELECT pg_advisory_xact_lock($1::bigint)', [LOCKS[name]]);

export { openDatabase, postgresOptions, lock };
