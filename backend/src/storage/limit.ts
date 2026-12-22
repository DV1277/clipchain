const { Transform } = require('stream');

// Aborts a stream once it passes maxBytes, whatever its headers claimed.
function limitBytes(maxBytes) {
  let seen = 0;
  return new Transform({
    transform(chunk, _encoding, done) {
      seen += chunk.length;
      if (seen <= maxBytes) return done(null, chunk);
      return done(Object.assign(new Error(`stream is larger than ${maxBytes} bytes`), { code: 'too_large' }));
    },
  });
}

module.exports = { limitBytes };
