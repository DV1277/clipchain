// Opening the database from a command-line tool.
import config from '../config.ts';
import { openDatabase } from '../db/index.ts';
import { migrate } from '../db/migrate.ts';

// Two processes on one PGlite folder can corrupt it, and PGlite does not check.
// This catches the common case, a server running on the configured port.
async function openForCli() {
  if (!config.databaseUrl) {
    const health = await fetch(`http://localhost:${config.port}/api/health`, { signal: AbortSignal.timeout(2000) })
      .then((res) => res.json() as Promise<{ payoutMode?: string }>).catch(() => null);
    if (health?.payoutMode) {
      throw new Error('The server is running and uses the embedded database, which only one process may open. Stop the server first.');
    }
  }
  const db = await openDatabase(config);
  await migrate(db);
  return db;
}

export { openForCli };
