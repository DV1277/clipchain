const { execFile } = require('child_process');
const ffmpegPath = require('../../backend/node_modules/ffmpeg-static');

// Always execFile with an argument list, never a shell string.
function ffmpeg(args, { timeoutMs = 300_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], { timeout: timeoutMs, maxBuffer: 1 << 24 }, (err, stdout, stderr) => {
      if (!err) return resolve();
      const detail = String(stderr).trim().split('\n').pop().slice(0, 300);
      return reject(new Error(err.killed ? `ffmpeg timed out after ${timeoutMs / 1000} s` : `ffmpeg: ${detail || err.message}`));
    });
  });
}

// A fixed thread count and no metadata, so the same ffmpeg build gives the
// same file, and nothing in the file says where it came from.
const ENCODE = ['-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-threads', '4', '-c:a', 'aac', '-ac', '2', '-ar', '44100', '-b:a', '96k'];
const CLEAN = ['-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', '-movflags', '+faststart'];

module.exports = { ffmpeg, ENCODE, CLEAN };
