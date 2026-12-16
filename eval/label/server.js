#!/usr/bin/env node
// Local page for labelling the test clips by hand.
//   node eval/label/server.js          open http://127.0.0.1:3210 on this computer
//   node eval/label/server.js --lan    also allow a phone on the same network
// The page never receives titles, categories, sources or AI scores.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');
const { toCsv, writeFileSafely } = require('../lib/csv');
const { PATHS, LABEL_COLUMNS, readManifest, readLabels } = require('../lib/common');
const { CLASSES, shuffled } = require('../lib/stats');

const PORT = 3210;
const ORDER_SEED = 20261216; // fixed, so the order is the same after a restart

function createServer({ ids, labelsFile, clipsDir, key = null }) {
  const order = shuffled([...ids].sort(), ORDER_SEED);
  const labels = new Map(readLabels(labelsFile).filter((r) => ids.includes(r.id) && CLASSES.includes(r.label)).map((r) => [r.id, r]));
  const save = () => writeFileSafely(labelsFile, toCsv(LABEL_COLUMNS, [...labels.values()].sort((a, b) => a.id.localeCompare(b.id))));
  const state = () => ({ order, labels: Object.fromEntries([...labels].map(([id, r]) => [id, r.label])) });

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  function sendClip(req, res, id) {
    const file = path.join(clipsDir, `${id}.mp4`);
    if (!ids.includes(id) || !fs.existsSync(file)) return json(res, 404, { error: 'This clip is missing. Run node eval/fetch.js.' });
    const { size } = fs.statSync(file);
    const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' };
    // Safari only plays video from servers that answer byte ranges.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!range || (!range[1] && !range[2])) {
      res.writeHead(200, { ...headers, 'content-length': size });
      return fs.createReadStream(file).pipe(res);
    }
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (key) {
      if (url.searchParams.get('key') === key) {
        res.writeHead(302, { 'set-cookie': `key=${key}; HttpOnly; SameSite=Strict; Path=/`, location: '/' });
        return res.end();
      }
      if (!(req.headers.cookie || '').split(/;\s*/).includes(`key=${key}`)) return json(res, 403, { error: 'Open the full link printed in the terminal.' });
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, state());
    const clip = /^\/clip\/([a-z0-9]+)$/.exec(url.pathname);
    if (req.method === 'GET' && clip) return sendClip(req, res, clip[1]);
    if (req.method === 'POST' && url.pathname === '/api/label') {
      // A JSON content type cannot be sent by another site without permission.
      if (req.headers['content-type'] !== 'application/json') return json(res, 415, { error: 'Send JSON.' });
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > 1000) req.destroy(); });
      return req.on('end', () => {
        let input;
        try { input = JSON.parse(body); } catch { input = null; }
        if (!input || !ids.includes(input.id) || (input.label !== null && !CLASSES.includes(input.label))) return json(res, 400, { error: 'Unknown clip or label.' });
        try {
          if (input.label === null) labels.delete(input.id);
          else labels.set(input.id, { id: input.id, label: input.label, labelled_at: new Date().toISOString() });
          save();
        } catch (err) {
          return json(res, 500, { error: `Could not save: ${err.message}` });
        }
        return json(res, 200, state());
      });
    }
    return json(res, 404, { error: 'Not found.' });
  });
}

function start() {
  const { values } = parseArgs({ options: { lan: { type: 'boolean' } }, strict: true });
  const ids = readManifest().map((r) => r.id).filter((id) => fs.existsSync(path.join(PATHS.clips, `${id}.mp4`)));
  if (!ids.length) { console.error('No clips yet. Run node eval/fetch.js first.'); process.exit(1); }
  const key = values.lan ? crypto.randomBytes(8).toString('hex') : null;
  const server = createServer({ ids, labelsFile: PATHS.labels, clipsDir: PATHS.clips, key });
  server.on('error', (err) => { console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Is the labelling page already running?` : err.message); process.exit(1); });
  server.listen(PORT, values.lan ? '0.0.0.0' : '127.0.0.1', () => {
    const suffix = key ? `/?key=${key}` : '';
    console.log(`${ids.length} clips to label. Open http://127.0.0.1:${PORT}${suffix}`);
    if (values.lan) {
      for (const a of Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal)) console.log(`On your phone: http://${a.address}:${PORT}${suffix}`);
    }
    console.log('Labels are saved to eval/labels.csv after every click. Press Ctrl+C to stop.');
  });
}

if (require.main === module) start();
module.exports = { createServer };
