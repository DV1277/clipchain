// Who may use /api/admin. This is the only way to give or take that role.
import config from '../config.ts';
import { record } from '../watch/audit.ts';
import { openForCli } from './database.ts';

const USAGE = `Choose who can use the admin queues.

  npm run admin -- grant <handle or email>
  npm run admin -- revoke <handle or email>

The person signs in on the website first. An email has to be a confirmed one.
It takes effect at their next request.

The database is the one in DATABASE_URL. Without it, the embedded PGlite
database is used, which only one process may open: stop the server first.`;

async function main([command, who]: string[]) {
  if (!['grant', 'revoke'].includes(command) || !who) {
    console.log(USAGE);
    if (command && command !== 'help') process.exitCode = 1;
    return;
  }
  const db = await openForCli();
  try {
    const byEmail = who.includes('@');
    const id = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        byEmail
          ? 'SELECT id FROM users WHERE email = $1 AND email_verified AND NOT is_temporary FOR UPDATE'
          : 'SELECT id FROM users WHERE handle = $1 AND NOT is_temporary FOR UPDATE',
        [who.toLowerCase()],
      );
      if (rows.length !== 1) throw new Error(`No account has that ${byEmail ? 'confirmed email' : 'handle'}.`);
      const role = command === 'grant' ? 'admin' : 'user';
      await tx.query('UPDATE users SET role = $2, updated_at = $3 WHERE id = $1', [rows[0].id, role, new Date()]);
      await record(tx, { actor: 'cli', action: `admin_${command}`, target: rows[0].id, at: new Date() });
      return rows[0].id;
    });
    console.log(command === 'grant' ? `Account ${id} is now an admin.` : `Account ${id} is no longer an admin.`);
  } finally {
    await db.close();
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
