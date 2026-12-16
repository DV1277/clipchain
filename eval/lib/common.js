const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { parseCsv, toCsv, writeFileSafely } = require('./csv');

const EVAL_DIR = path.join(__dirname, '..');
const PATHS = {
  manifest: path.join(EVAL_DIR, 'manifest.csv'),
  labels: path.join(EVAL_DIR, 'labels.csv'),
  clips: path.join(EVAL_DIR, 'clips'),
  cache: path.join(EVAL_DIR, 'cache'),
  runs: path.join(EVAL_DIR, 'cache', 'runs'),
  usage: path.join(EVAL_DIR, 'cache', 'twelvelabs-usage.jsonl'),
  duplicates: path.join(EVAL_DIR, 'duplicates.json'),
  results: path.join(EVAL_DIR, 'results.json'),
  report: path.join(EVAL_DIR, 'REPORT.md'),
};

const MANIFEST_COLUMNS = ['id', 'category', 'title', 'page_url', 'file_url', 'licence', 'author', 'start_seconds', 'duration_seconds', 'audio', 'in_prompt_examples', 'sha256'];
const LABEL_COLUMNS = ['id', 'label', 'labelled_at'];

const readManifest = () => parseCsv(fs.readFileSync(PATHS.manifest, 'utf8'));
const writeManifest = (rows) => writeFileSafely(PATHS.manifest, toCsv(MANIFEST_COLUMNS, rows));
const readLabels = (file = PATHS.labels) => (fs.existsSync(file) ? parseCsv(fs.readFileSync(file, 'utf8')) : []);
const clipPath = (id) => path.join(PATHS.clips, `${id}.mp4`);

// --ids a,b and --limit n, shared by every script.
function selectRows(rows, { ids, limit }) {
  let chosen = rows;
  if (ids) {
    const wanted = ids.split(',').map((s) => s.trim()).filter(Boolean);
    const unknown = wanted.filter((id) => !rows.some((r) => r.id === id));
    if (unknown.length) throw new Error(`not in the manifest: ${unknown.join(', ')}`);
    chosen = rows.filter((r) => wanted.includes(r.id));
  }
  return limit === undefined ? chosen : chosen.slice(0, limit);
}

function positive(name, raw, { integer = true } = {}) {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!(n > 0) || (integer && !Number.isInteger(n))) throw new Error(`--${name} must be a positive ${integer ? 'whole ' : ''}number`);
  return n;
}

const flags = (options) => parseArgs({ options, strict: true }).values;

function main(fn) {
  fn().catch((err) => { console.error(`Error: ${err.message}`); process.exitCode = 1; });
}

module.exports = { PATHS, MANIFEST_COLUMNS, LABEL_COLUMNS, readManifest, writeManifest, readLabels, clipPath, selectRows, positive, flags, main };
