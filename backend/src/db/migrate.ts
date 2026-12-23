import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { lock, openDatabase } from './index.ts';

const MIGRATIONS_DIR = path.join(import.meta.dirname, 'migrations');

// Applies each .sql file once, in name order. Everything runs in a single
// transaction, so a failing migration leaves the schema as it was.
async function migrate(db) {
  return db.transaction(async (tx) => {
    await lock(tx, 'migrations');
    // Created only when missing: CREATE TABLE IF NOT EXISTS asks for the right
    // to create even when the table is there, which a separate worker's
    // database login need not have (docs/DEPLOY.md).
    const { rows: [{ found }] } = await tx.query(`SELECT to_regclass('schema_migrations') IS NOT NULL AS found`);
    if (!found) {
      await tx.exec(`CREATE TABLE schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    }
    const { rows } = await tx.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));

    const pending = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
    for (const name of pending) {
      await tx.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    return pending;
  });
}

export { migrate };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  (async () => {
    const { default: config } = await import('../config.ts');
    const db = await openDatabase(config);
    const applied = await migrate(db);
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
    await db.close();
  })().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  });
}
