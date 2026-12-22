// Runs the bundled ffmpeg and ffprobe. Always execFile (never a shell), always
// with a timeout. Uploaded files are untrusted, so inputs are limited to local
// files in the container formats we accept: without this a crafted playlist
// could make ffmpeg open other files or URLs.
import { execFile } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

// ffmpeg-static's types describe the module, but at run time its default
// export is the path to the binary.
const ffmpegPath = ffmpegStatic as unknown as string;

const ffprobePath = ffprobeStatic.path;

// Left alone, ffmpeg starts a thread for every core it can see, and on a shared
// host it sees all of them. Each thread keeps its own frames: a 4K phone clip
// needed 942 MB that way and 309 MB with one thread, for the same processor time.
const THREADS = String(Number(process.env.VIDEO_THREADS) || 1);
const threads = ['-threads', THREADS]; // before -i for decoding, after it for encoding

const inputArgs = (filePath) => [
  '-protocol_whitelist', 'file',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
  '-i', `file:${filePath}`,
];

function run(binary: string, args: string[], { timeoutMs, encoding = 'utf8', maxBuffer = 16 * 1024 * 1024 }: { timeoutMs: number; encoding?: string; maxBuffer?: number }): Promise<any> {
  return new Promise((resolve, reject) => {
    execFile(binary, args, { timeout: timeoutMs, killSignal: 'SIGKILL', encoding, maxBuffer }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const detail = String(stderr || '').trim().split('\n').pop().slice(0, 300);
      const wrapped: Error & { interrupted?: boolean; timedOut?: boolean } = new Error(err.killed ? `timed out after ${timeoutMs} ms` : detail || `exited with ${err.signal || err.code}`);
      // Out of time, or killed by the host for using too much memory. Neither
      // says anything about the video, so callers must not blame the file.
      wrapped.interrupted = Boolean(err.killed || err.signal);
      return reject(wrapped);
    });
  });
}

// One conversion at a time, so two large clips cannot use up the server's
// memory together. The time limit starts when a conversion does, not while it
// waits. `first: true` jobs skip the line: the models wait for their copy, while
// the fingerprint runs alongside them and can wait.
const waiting = [];
let busy = false;
function next() {
  if (busy || !waiting.length) return;
  busy = true;
  const job = waiting.shift();
  run(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', '-filter_threads', THREADS, ...job.args], job.options)
    .then(job.resolve, job.reject)
    .finally(() => { busy = false; next(); });
}
function ffmpeg(args, { first = false, ...options }) {
  return new Promise((resolve, reject) => {
    const job = { args, options, first, resolve, reject };
    // A first job goes behind the other first jobs and ahead of the rest.
    const at = first ? waiting.findIndex((j) => !j.first) : -1;
    waiting.splice(at === -1 ? waiting.length : at, 0, job);
    next();
  });
}
const ffprobe = (args, options) => run(ffprobePath, ['-v', 'error', ...args], options);

export { ffmpeg, ffprobe, inputArgs, threads };
