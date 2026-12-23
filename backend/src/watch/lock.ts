// Everything that decides whether a clip may be in Watch (hiding it for a
// report, keeping it, the copy job going live, a person's approval) locks the
// clip's row first, with this, and decides in a later statement.
//
// Postgres runs at READ COMMITTED: a statement sees what was committed when it
// began. A statement that waits for a row lock re-reads the row it waited for,
// but not other rows it joined or looked up in a subquery. So a decision made
// in the same statement that waits can use an old answer: the copy job would
// mark a clip live that was hidden meanwhile, and "keep" on one report would
// not see an urgent report filed meanwhile. A statement that starts after the
// lock is held sees both.
//
// NO KEY UPDATE, not UPDATE: rows that only point at the clip (a guess, a job,
// a report) can still be written meanwhile. Take it before any such write in the
// same transaction, and never ask for more on the clip afterwards: a
// transaction that already holds the foreign key's weaker lock and then asks
// for a stronger one can deadlock with another that does the same.
//
// PGlite has one connection, so the tests cannot show this.
const lockClip = (tx, clipId: string) => tx.query('SELECT 1 FROM clips WHERE id = $1 FOR NO KEY UPDATE', [clipId]);

export { lockClip };
