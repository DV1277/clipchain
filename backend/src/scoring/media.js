// Runs the bundled ffmpeg and ffprobe. Always execFile (never a shell), always
// with a timeout. Uploaded files are untrusted, so inputs are limited to local
// files in the container formats we accept: without this a crafted playlist
// could make ffmpeg open other files or URLs.
const { execFile } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const ffprobePath = require('ffprobe-static').path;

const inputArgs = (filePath) => [
  '-protocol_whitelist', 'file',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
  '-i', `file:${filePath}`,
];

function run(binary, args, { timeoutMs, encoding = 'utf8', maxBuffer = 16 * 1024 * 1024 }) {
  return new Promise((resolve, reject) => {
    execFile(binary, args, { timeout: timeoutMs, killSignal: 'SIGKILL', encoding, maxBuffer }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const detail = String(stderr || '').trim().split('\n').pop().slice(0, 300);
      const wrapped = new Error(err.killed ? `timed out after ${timeoutMs} ms` : detail || `exited with ${err.code}`);
      wrapped.timedOut = Boolean(err.killed);
      return reject(wrapped);
    });
  });
}

const ffmpeg = (args, options) => run(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', ...args], options);
const ffprobe = (args, options) => run(ffprobePath, ['-v', 'error', ...args], options);

module.exports = { ffmpeg, ffprobe, inputArgs };
