import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import { ApiError } from './errors.ts';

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

// Seconds into the uploaded file, or null when not given. The worker checks them
// again against the real length.
function trimPoints({ trimStart, trimEnd }, maxSeconds) {
  const read = (value, name) => {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 86_400) {
      throw invalid(`${name} must be a number of seconds, 0 or more.`);
    }
    return value;
  };
  const start = read(trimStart, 'trimStart');
  const end = read(trimEnd, 'trimEnd');
  if (end !== null) {
    const kept = end - (start ?? 0);
    if (!(kept >= 0.1)) throw invalid('trimEnd must be at least a tenth of a second after trimStart.');
    // 70.1 - 10.1 is a hair over 60 in floating point.
    if (kept > maxSeconds + 0.05) {
      throw new ApiError(400, 'clip_too_long', `The part you keep must be ${maxSeconds} seconds or shorter.`);
    }
  }
  return { start, end };
}

// The browser's name for the video that was picked (SOURCE_KEY in shared/flow.ts).
function sourceKeyInput(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw invalid('sourceKey must be 64 lowercase hex characters.');
  return value;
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

export { CATEGORIES, EXTENSIONS, invalid, clipId, text, trimPoints, sourceKeyInput, oneOf, wallet, signatureBytes, body };
