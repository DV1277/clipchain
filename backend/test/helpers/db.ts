// The database a test runs on. In memory (PGlite) unless TEST_DATABASE_URL
// names a Postgres server: then each test gets a schema of its own, created
// here and dropped when the test closes its database. That runs the tests on
// real Postgres, where transactions really do run at the same time, without
// touching any table outside that schema. Advisory locks are shared by the
// whole database, so a test can briefly wait on a server using the same one.
import { randomBytes } from 'node:crypto';
import { openDatabase } from '../../src/db/index.ts';

async function onBase(base: string, sql: string) {
  const db = await openDatabase({ databaseUrl: base });
  try { await db.exec(sql); } finally { await db.close(); }
}

export async function openTestDatabase() {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) return openDatabase();
  const schema = `test_${randomBytes(6).toString('hex')}`;
  await onBase(base, `CREATE SCHEMA ${schema}`);
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const db = await openDatabase({ databaseUrl: url.toString() });
  const close = db.close;
  return {
    ...db,
    async close() {
      await close();
      await onBase(base, `DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    },
  };
}
