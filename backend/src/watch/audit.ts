// The add-only record of who did what. Pass the transaction that makes the
// change, so a change is never saved without its entry. Never put contact
// details, report text or links in `detail`.
async function record(conn, { actor, action, target, at, detail = null }: {
  actor: string; action: string; target: string; at: Date; detail?: string | null;
}) {
  await conn.query(
    'INSERT INTO audit_log (actor, action, target, detail, at) VALUES ($1, $2, $3, $4, $5)',
    [actor, action, target, detail, at],
  );
}

export { record };
