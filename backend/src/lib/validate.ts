const bs58 = require('bs58').default || require('bs58');
const { PublicKey } = require('@solana/web3.js');
const { ApiError } = require('./errors');

const CATEGORIES = ['Natural Event', 'Weather', 'Wildlife', 'Astronomical', 'Sports', 'Other'];
const EXTENSIONS = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const invalid = (message) => new ApiError(400, 'invalid_request', message);

function clipId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new ApiError(400, 'invalid_id', 'That is not a valid clip id.');
  }
  return value;
}

// Text is stored as plain data and returned as JSON, so quotes, tags and paths
// need no escaping. Control characters go because Postgres rejects NUL and the
// rest only serve to confuse logs.
function text(value, name, { max, required = false }) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw invalid(`${name} must be text.`);
  const clean = value.toWellFormed().replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  if (required && !clean) throw invalid(`${name} is required.`);
  if (clean.length > max) throw invalid(`${name} must be ${max} characters or fewer.`);
  return clean || null;
}

function oneOf(value, name, options) {
  if (!options.includes(value)) throw invalid(`${name} must be one of: ${options.join(', ')}.`);
  return value;
}

function wallet(value) {
  try {
    // Off-curve addresses have no private key, so they could never sign a claim.
    if (typeof value === 'string' && value.length <= 44 && PublicKey.isOnCurve(new PublicKey(value).toBytes())) {
      return value;
    }
  } catch { /* fall through */ }
  throw invalid('walletAddress must be a Solana wallet address.');
}

function signatureBytes(value) {
  try {
    const bytes = typeof value === 'string' && value.length <= 100 ? bs58.decode(value) : [];
    if (bytes.length === 64) return bytes;
  } catch { /* fall through */ }
  throw new ApiError(401, 'bad_signature', 'The signature is not valid.');
}

function body(req) {
  const value = req.body;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid('Send a JSON object.');
  return value;
}

module.exports = { CATEGORIES, EXTENSIONS, invalid, clipId, text, oneOf, wallet, signatureBytes, body };
