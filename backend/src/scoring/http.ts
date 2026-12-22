const { setTimeout: sleep } = require('timers/promises');

const TOTAL_TIMEOUT_MS = 120_000; // for one model, all attempts included
const RETRY_WAITS_MS = [2_000, 6_000, 15_000];
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

// POSTs JSON and returns the parsed reply. Retries rate limits, server errors
// and dropped connections until the attempts or the total time run out.
// `attemptTimeoutMs` gives up on a single hung request early so there is time
// to try again. Leave it out when a repeat could be billed twice.
// `secret` is blanked out of any error text.
async function postJson({ provider, url, headers, body, secret, totalTimeoutMs = TOTAL_TIMEOUT_MS, attemptTimeoutMs = totalTimeoutMs, waitsMs = RETRY_WAITS_MS }) {
  const deadline = Date.now() + totalTimeoutMs;
  const payload = JSON.stringify(body);
  const redact = (text) => (secret ? String(text).split(secret).join('[hidden]') : String(text));

  for (let attempt = 0; ; attempt++) {
    let problem;
    let retry;
    let retryAfterMs = 0;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: payload,
        signal: AbortSignal.timeout(Math.max(1, Math.min(attemptTimeoutMs, deadline - Date.now()))),
      });
      const text = await response.text();
      if (response.ok) {
        try {
          return JSON.parse(text);
        } catch {
          throw Object.assign(new Error('the reply was not JSON'), { final: true });
        }
      }
      problem = `HTTP ${response.status}: ${text.replace(/\s+/g, ' ').slice(0, 300)}`;
      retry = RETRY_STATUS.has(response.status);
      retryAfterMs = (Number(response.headers.get('retry-after')) || 0) * 1000;
    } catch (err) {
      const timedOut = err.name === 'TimeoutError';
      if (timedOut && Date.now() >= deadline - 50) throw new Error(`${provider}: no answer within ${totalTimeoutMs / 1000} s`);
      problem = timedOut ? `no answer within ${attemptTimeoutMs / 1000} s` : err.cause?.code || err.message;
      retry = !err.final;
    }

    const wait = Math.max(waitsMs[attempt] ?? 0, retryAfterMs);
    if (!retry || attempt >= waitsMs.length || Date.now() + wait >= deadline) {
      throw new Error(redact(`${provider}: ${problem} (attempt ${attempt + 1})`));
    }
    console.warn(redact(`[scoring] ${provider}: ${problem}. Trying again in ${wait} ms.`));
    await sleep(wait);
  }
}

module.exports = { postJson, TOTAL_TIMEOUT_MS };
