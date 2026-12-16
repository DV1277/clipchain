const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PATHS } = require('./common');
const { writeFileSafely } = require('./csv');
const { bandMiddle } = require('./stats');

const SCORING_DIR = path.join(__dirname, '../../backend/src/scoring');

// Identifies the exact scoring code and models, so results from two versions
// are never mixed into one set of numbers.
function scoringFingerprint({ geminiModel, twelvelabsModel }) {
  const hash = crypto.createHash('sha256');
  for (const file of fs.readdirSync(SCORING_DIR).filter((f) => f.endsWith('.js')).sort()) {
    hash.update(file).update(fs.readFileSync(path.join(SCORING_DIR, file)));
  }
  return hash.update(`${geminiModel}|${twelvelabsModel}`).digest('hex').slice(0, 12);
}

const runFile = (id, run) => path.join(PATHS.runs, `${id}.run${run}.json`);
const readRun = (id, run) => { try { return JSON.parse(fs.readFileSync(runFile(id, run), 'utf8')); } catch { return null; } };
const writeRun = (record) => writeFileSafely(runFile(record.id, record.run), `${JSON.stringify(record, null, 2)}\n`);

function readAllRuns(dir = PATHS.runs) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

// Usage is written down before each call, so a crash can only over-count.
const addUsage = (entry) => fs.appendFileSync(PATHS.usage, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
function usedSeconds(file = PATHS.usage) {
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).reduce((sum, line) => sum + JSON.parse(line).seconds, 0);
}

// RECONSTRUCTION of the hackathon formula, not a run of the old code:
//   score = gemini rarity * 0.7 + 0.5 * 10 * 0.3
// The TwelveLabs half was always 0.5 because that call always fell back.
// The old prompt asked Gemini for a 0-10 number. The new one asks for a class,
// so the middle of the class's score band stands in for that number.
function oldFormula(receipt) {
  const gemini = receipt?.models?.find((m) => m.provider === 'gemini');
  if (!gemini) return null;
  return Math.round((bandMiddle(gemini.frequencyClass) * 0.7 + 0.5 * 10 * 0.3) * 10) / 10;
}

const failedModels = (record) => ['gemini', 'twelvelabs'].filter((m) => record.stages?.[m] === 'error');

module.exports = { scoringFingerprint, readRun, writeRun, readAllRuns, addUsage, usedSeconds, oldFormula, failedModels };
