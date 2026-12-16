const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer } = require('../label/server');

async function open(t, key = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipchain-label-'));
  const ids = ['c01', 'c02', 'c03'];
  for (const id of ids) fs.writeFileSync(path.join(dir, `${id}.mp4`), '0123456789');
  const labelsFile = path.join(dir, 'labels.csv');
  const server = createServer({ ids, labelsFile, clipsDir: dir, key });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.close(); server.closeAllConnections(); fs.rmSync(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const label = (body, type = 'application/json') => fetch(`${base}/api/label`, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
  return { base, label, labelsFile };
}

test('labels are saved at once and can be undone', async (t) => {
  const { label, labelsFile } = await open(t);
  assert.equal((await label({ id: 'c02', label: 'rare' })).status, 200);
  assert.match(fs.readFileSync(labelsFile, 'utf8'), /^id,label,labelled_at\nc02,rare,/);
  await label({ id: 'c02', label: null });
  assert.equal(fs.readFileSync(labelsFile, 'utf8'), 'id,label,labelled_at\n');
});

test('bad labels, clips and content types are refused', async (t) => {
  const { label, base } = await open(t);
  assert.equal((await label({ id: 'c02', label: 'amazing' })).status, 400);
  assert.equal((await label({ id: '../x', label: 'rare' })).status, 400);
  assert.equal((await label({ id: 'c02', label: 'rare' }, 'text/plain')).status, 415);
  assert.equal((await fetch(`${base}/clip/c99`)).status, 404);
});

test('the page gets ids and labels only', async (t) => {
  const { base } = await open(t);
  const state = await (await fetch(`${base}/api/state`)).json();
  assert.deepEqual(Object.keys(state), ['order', 'labels']);
  assert.deepEqual([...state.order].sort(), ['c01', 'c02', 'c03']);
});

test('clips answer byte ranges', async (t) => {
  const { base } = await open(t);
  const part = await fetch(`${base}/clip/c01`, { headers: { range: 'bytes=2-4' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 2-4/10');
  assert.equal(await part.text(), '234');
});

test('network mode needs the key', async (t) => {
  const { base } = await open(t, 'abc');
  assert.equal((await fetch(`${base}/api/state`)).status, 403);
  const first = await fetch(`${base}/?key=abc`, { redirect: 'manual' });
  assert.equal(first.status, 302);
  assert.equal((await fetch(`${base}/api/state`, { headers: { cookie: 'key=abc' } })).status, 200);
});
