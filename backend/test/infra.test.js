const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { openDatabase, postgresOptions } = require('../src/db');
const { migrate } = require('../src/db/migrate');
const { createS3Storage } = require('../src/storage/s3');
const { createLocalStorage } = require('../src/storage/local');

test('migrations run once and transactions roll back', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  assert.deepEqual(await migrate(db), ['001_init.sql', '002_attempts_and_settings.sql']);
  assert.deepEqual(await migrate(db), []);
  await assert.rejects(db.transaction(async (tx) => {
    await tx.query(`INSERT INTO app_settings VALUES ('a', 'b')`);
    throw new Error('stop');
  }), /stop/);
  assert.equal((await db.query('SELECT * FROM app_settings')).rows.length, 0);
});

test('hosted databases use verified SSL, local ones do not', () => {
  const ssl = (url) => postgresOptions(url).ssl;
  assert.deepEqual(ssl('postgres://u:p@x.neon.tech/db?sslmode=require'), { rejectUnauthorized: true });
  assert.equal(ssl('postgres://u:p@localhost:5432/db'), false);
  assert.equal(ssl('postgres://u:p@dpg-abc-a/db'), false);
  assert.ok(!postgresOptions('postgres://u:p@x.neon.tech/db?sslmode=require').connectionString.includes('sslmode'));
});

test('S3 upload links sign the content type and length', async () => {
  const s3 = createS3Storage({ endpoint: 'https://example.r2.cloudflarestorage.com', region: 'auto', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' });
  const { url, headers } = await s3.presignPut({ key: 'clips/x.mp4', contentType: 'video/mp4', size: 123 });
  const { searchParams, pathname } = new URL(url);
  assert.equal(pathname, '/b/clips/x.mp4');
  assert.deepEqual(searchParams.get('X-Amz-SignedHeaders').split(';').sort(), ['content-length', 'content-type', 'host']);
  assert.equal(searchParams.get('X-Amz-Expires'), '600');
  assert.ok(![...searchParams.keys()].some((name) => /checksum|acl/i.test(name)));
  assert.deepEqual(headers, { 'Content-Type': 'video/mp4' });
});

test('viewing links are signed and expire quickly', async () => {
  const s3 = createS3Storage({ endpoint: 'https://example.r2.cloudflarestorage.com', region: 'auto', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' });
  const { url, expiresInSeconds } = await s3.presignGet('clips/x.mp4');
  assert.equal(expiresInSeconds, 300);
  assert.equal(new URL(url).searchParams.get('X-Amz-Expires'), '300');
  assert.ok(new URL(url).searchParams.get('X-Amz-Signature'));
});

test('the S3 driver reads, deletes and reports missing objects', async (t) => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url.split('?')[0]}`);
    if (req.url.includes('missing')) { res.statusCode = 404; return res.end(); }
    if (req.method === 'DELETE') { res.statusCode = 204; return res.end(); }
    res.setHeader('Content-Length', 5);
    return res.end(req.method === 'HEAD' ? undefined : 'hello');
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const s3 = createS3Storage({ endpoint: `http://127.0.0.1:${server.address().port}`, region: 'auto', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' });
  const file = `${require('os').tmpdir()}/clipchain-s3-${process.pid}`;
  t.after(() => require('fs').rmSync(file, { force: true }));

  assert.deepEqual(await s3.head('clips/a.mp4'), { size: 5 });
  assert.equal(await s3.head('clips/missing.mp4'), null);
  await s3.downloadTo('clips/a.mp4', file, 5);
  assert.equal(require('fs').readFileSync(file, 'utf8'), 'hello');
  await assert.rejects(s3.downloadTo('clips/a.mp4', file, 4), { code: 'too_large' });
  await s3.delete('clips/a.mp4');
  assert.ok(seen.includes('DELETE /b/clips/a.mp4'));
});

test('local storage refuses keys it did not make', async () => {
  const storage = createLocalStorage({ localObjectsDir: '/nonexistent', publicApiUrl: '' });
  await assert.rejects(storage.delete('../../etc/passwd'), /invalid storage key/);
});
