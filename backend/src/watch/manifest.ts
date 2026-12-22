// The clips scoring was tested on (eval/manifest.csv) must never appear in
// Watch, so people's guesses stay a clean second opinion. Without the file
// there is nothing to check against.
import fs from 'fs';
import path from 'path';

const MANIFEST = path.join(import.meta.dirname, '../../../eval/manifest.csv');

function inEvalSet({ sha256, source = null }: { sha256?: string | null; source?: string | null }, file = MANIFEST): boolean {
  let manifest: string;
  try {
    manifest = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err; // there but unreadable: refuse rather than guess
  }
  if (sha256 && manifest.toLowerCase().includes(sha256.toLowerCase())) return true;
  // The page or file address of a clip in the set, whole fields only.
  return Boolean(source) && [`,${source},`, `,"${source}",`].some((field) => manifest.includes(field));
}

export { inEvalSet, MANIFEST };
