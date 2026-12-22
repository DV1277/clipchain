// Lets Better Auth (through Kysely) use the database in db/index.ts, so the
// same code runs on embedded PGlite and on Postgres, over one connection pool.
import { PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import type { CompiledQuery, DatabaseConnection, Dialect, Driver, QueryResult } from 'kysely';

const WRITES = /^\s*(insert|update|delete|merge)\b/i;
const ROLLED_BACK = Symbol('rolled back');

class Connection implements DatabaseConnection {
  db: any;
  // Set while a transaction is open on this connection.
  open: { tx: any; commit: () => void; rollback: () => void } | null = null;
  done?: Promise<unknown>;

  constructor(db: any) {
    this.db = db;
  }

  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const result = await (this.open?.tx ?? this.db).query(query.sql, [...query.parameters]);
    // node-postgres says rowCount, PGlite says affectedRows.
    const affected = result.rowCount ?? result.affectedRows ?? 0;
    return { rows: result.rows, ...(WRITES.test(query.sql) && { numAffectedRows: BigInt(affected) }) };
  }

  async* streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('Streaming is not supported.');
  }
}

// db.transaction() takes a callback, while Kysely wants begin, commit and
// rollback as separate calls. So the callback is held open until one of the
// last two is called.
function begin(db: any, connection: Connection) {
  return new Promise<void>((ready, failed) => {
    let commit: () => void;
    let rollback: () => void;
    const outcome = new Promise<void>((resolve, reject) => {
      commit = resolve;
      rollback = () => reject(ROLLED_BACK);
    });
    outcome.catch(() => {});
    const done: Promise<unknown> = db.transaction((tx: any) => {
      connection.open = { tx, commit, rollback };
      ready();
      return outcome;
    });
    connection.done = done;
    done.catch(failed); // could not even start
  });
}

function createDialect(db: any): Dialect {
  const driver: Driver = {
    init: async () => {},
    acquireConnection: async () => new Connection(db),
    beginTransaction: (connection) => begin(db, connection as Connection),
    async commitTransaction(connection: Connection) {
      connection.open.commit();
      connection.open = null;
      await connection.done; // a failed COMMIT surfaces here
    },
    async rollbackTransaction(connection: Connection) {
      connection.open.rollback();
      connection.open = null;
      await connection.done.catch((err) => { if (err !== ROLLED_BACK) throw err; });
    },
    releaseConnection: async () => {},
    destroy: async () => {},
  };
  return {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => driver,
    createIntrospector: (kysely) => new PostgresIntrospector(kysely),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  };
}

export { createDialect };
