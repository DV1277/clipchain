const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { ffmpeg, inputArgs, threads } = require('./media');

// Limits from the TwelveLabs analyze docs: at least 360x360, aspect ratio
// between 1:2.4 and 2.4:1. The ratio used here leaves room for rounding.
const MIN_SIDE = 360;
const MAX_RATIO = 2.35;
// Gemini allows 20 MB for the whole request and base64 adds a third.
const MAX_PROXY_BYTES = 14 * 1024 * 1024;
const MAX_PROXY_SECONDS = 60;

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const evenUp = (n) => Math.ceil(n / 2) * 2;

// Picture size and padded canvas size, both at most 1280 on the long side and
// 720 on the short side.
function proxySize(width, height) {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(1280 / long, 720 / short, Math.max(1, MIN_SIDE / short));
  const w = even(width * scale);
  const h = even(height * scale);
  return {
    width: w,
    height: h,
    canvasWidth: evenUp(Math.max(w, MIN_SIDE, h / MAX_RATIO)),
    canvasHeight: evenUp(Math.max(h, MIN_SIDE, w / MAX_RATIO)),
  };
}

// Makes the copy that both models see. Returns base64 so that no public URL is
// needed. Metadata (location, device, title) is removed so it can neither leak
// nor influence a model.
async function makeProxy(filePath, { width, height }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clipchain-proxy-'));
  const outPath = path.join(dir, 'proxy.mp4');
  try {
    const size = proxySize(width, height);
    await ffmpeg([
      ...threads, ...inputArgs(filePath),
      '-t', String(MAX_PROXY_SECONDS),
      '-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn',
      '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact',
      '-vf', `scale=${size.width}:${size.height},pad=${size.canvasWidth}:${size.canvasHeight}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p`,
      '-fpsmax', '30',
      '-c:v', 'libx264', ...threads, '-preset', 'veryfast', '-crf', '26', '-maxrate', '1500k', '-bufsize', '3000k',
      '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-ar', '44100',
      '-movflags', '+faststart', '-y', outPath,
    ], { timeoutMs: 6 * 60_000 });
    const data = await fs.readFile(outPath);
    if (data.length > MAX_PROXY_BYTES) throw new Error(`the normalised copy is too large (${data.length} bytes)`);
    return { base64: data.toString('base64'), mimeType: 'video/mp4', bytes: data.length, ...size };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

module.exports = { makeProxy, proxySize };
