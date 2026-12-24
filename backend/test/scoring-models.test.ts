import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseAnswer, ANSWER_SCHEMA, PROMPT } from '../src/scoring/prompt.ts';
import { postJson } from '../src/scoring/http.ts';
import * as gemini from '../src/scoring/gemini.ts';
import * as twelvelabs from '../src/scoring/twelvelabs.ts';
import { analyzeClip } from '../src/scoring/index.ts';
import config from '../src/config.ts';
import type { AddressInfo } from 'node:net';

const good = {
  evidence: ['A funnel touches the ground', 'Debris circles its base'], description: 'A tornado crosses a field.', event_type: 'Tornado',
  authenticity: 'original', category: 'Weather', frequency_class: 'rare', confidence_percent: 88,
};
const who = { provider: 'gemini', model: 'm' };
const parse = (over) => parseAnswer(JSON.stringify({ ...good, ...over }), who);
const proxy = { base64: 'AAAA', mimeType: 'video/mp4' };

test('a complete answer becomes a receipt entry', () => {
  assert.deepEqual(parse({}), {
    provider: 'gemini', model: 'm', eventType: 'Tornado', category: 'Weather', frequencyClass: 'rare', confidence: 0.88,
    authenticity: 'original', description: good.description, evidence: good.evidence,
  });
});

test('missing or invalid answers are errors, never defaults', () => {
  const bad = [
    { evidence: [] }, { evidence: 'text' }, { evidence: [' '] }, { description: '' }, { event_type: null }, { authenticity: 'real' },
    { category: 'Cats' }, { frequency_class: 'legendary' }, { frequency_class: undefined },
    { confidence_percent: undefined }, { confidence_percent: 101 }, { confidence_percent: 0.9 }, { confidence_percent: '90' },
  ];
  for (const over of bad) assert.throws(() => parse(over), /unusable answer/, JSON.stringify(over));
  for (const text of ['', 'null', '[]', 'rare', '{"evidence":', undefined]) assert.throws(() => parseAnswer(text, who), /unusable answer/);
});

test('repeated evidence counts once', () => {
  assert.deepEqual(parse({ evidence: ['Same', 'Same', ' Same '] }).evidence, ['Same']);
});

test('both providers get the same instruction, schema and clip', () => {
  const g = gemini.buildRequest(proxy);
  const t = twelvelabs.buildRequest(proxy, 'pegasus1.6');
  assert.equal(g.contents[0].parts[0].inlineData.data, 'AAAA');
  assert.equal(g.contents[0].parts[1].text, PROMPT);
  assert.equal(g.generationConfig.responseFormat.text.schema, ANSWER_SCHEMA);
  assert.deepEqual(t.video, { type: 'base64_string', base64_string: 'AAAA' });
  assert.equal(t.prompt, PROMPT);
  assert.equal(t.stream, false);
  assert.equal(t.response_format.json_schema, ANSWER_SCHEMA);
});

test('cut-off, blocked and empty replies are errors', () => {
  const text = JSON.stringify(good);
  assert.equal(gemini.readReply({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hm', thought: true }, { text }] } }] }, 'm').confidence, 0.88);
  assert.throws(() => gemini.readReply({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text }] } }] }, 'm'), /MAX_TOKENS/);
  assert.throws(() => gemini.readReply({ promptFeedback: { blockReason: 'SAFETY' } }, 'm'), /SAFETY/);
  assert.throws(() => gemini.readReply({}, 'm'), /unusable/);
  assert.equal(twelvelabs.readReply({ data: text, finish_reason: 'stop' }, 'm').provider, 'twelvelabs');
  assert.throws(() => twelvelabs.readReply({ data: text, finish_reason: 'length' }, 'm'), /length/);
  assert.throws(() => twelvelabs.readReply({}, 'm'), /unusable/);
});

// Serves the given [status, body] replies in order.
async function withServer(replies, run) {
  let calls = 0;
  const server = http.createServer((req, res) => {
    const reply = replies[Math.min(calls++, replies.length - 1)];
    req.resume();
    if (!reply) return; // never answer
    res.writeHead(reply[0], reply[2]);
    res.end(reply[1]);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const options = { provider: 'test', url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, headers: {}, body: {}, waitsMs: [5, 5, 5] };
    await run(options, () => calls);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('429 and 5xx are retried, then succeed', async (t) => {
  t.mock.method(console, 'warn', () => {});
  await withServer([[429, 'slow down'], [503, 'busy'], [200, '{"ok":1}']], async (options, calls) => {
    assert.deepEqual(await postJson(options), { ok: 1 });
    assert.equal(calls(), 3);
  });
});

test('retries stop after the last wait', async (t) => {
  t.mock.method(console, 'warn', () => {});
  await withServer([[500, 'down']], async (options, calls) => {
    await assert.rejects(postJson(options), /HTTP 500: down \(attempt 4\)/);
    assert.equal(calls(), 4);
  });
});

test('other client errors are not retried, and the key is hidden', async () => {
  await withServer([[400, 'bad key sk-secret']], async (options, calls) => {
    await assert.rejects(postJson({ ...options, secret: 'sk-secret' }), (err: Error) => /HTTP 400/.test(err.message) && !err.message.includes('sk-secret'));
    assert.equal(calls(), 1);
  });
});

test('a server that never answers hits the total timeout', async () => {
  await withServer([null], async (options) => {
    await assert.rejects(postJson({ ...options, totalTimeoutMs: 100 }), /no answer within/);
  });
});

test('one hung request is retried when an attempt limit is set', async (t) => {
  t.mock.method(console, 'warn', () => {});
  await withServer([null, [200, '{"ok":1}']], async (options, calls) => {
    assert.deepEqual(await postJson({ ...options, attemptTimeoutMs: 200 }), { ok: 1 });
    assert.equal(calls(), 2);
  });
});

test('a Retry-After longer than the time left gives up at once', async () => {
  await withServer([[429, 'later', { 'retry-after': '600' }]], async (options, calls) => {
    await assert.rejects(postJson(options), /HTTP 429/);
    assert.equal(calls(), 1);
  });
});

const ok = (provider) => async () => parseAnswer(JSON.stringify(good), { provider, model: 'm' });
const down = async () => { throw new Error('HTTP 503'); };
async function analyze(deps) {
  const stages = [];
  const result = await analyzeClip(
    { filePath: 'unused', declaredCategory: 'Weather', onStage: (stage, state) => stages.push(`${stage}:${state}`) },
    { prepare: async () => proxy, ...deps },
  );
  return { result, stages };
}

test('both models up: scored', async () => {
  const { result, stages } = await analyze({ gemini: ok('gemini'), twelvelabs: ok('twelvelabs') });
  assert.equal(result.outcome, 'scored');
  assert.ok(result.scoreX10 >= 70 && result.scoreX10 <= 84);
  assert.deepEqual(stages.slice(-2), ['scoring:running', 'scoring:done']);
});

test('model failures never throw and never score', async (t) => {
  t.mock.method(console, 'error', () => {});
  const one = await analyze({ gemini: ok('gemini'), twelvelabs: down });
  assert.equal(one.result.outcome, 'needs_review');
  assert.equal(one.result.scoreX10, null);
  assert.equal(one.result.receipt.agreement, 'single');
  assert.ok(one.stages.includes('twelvelabs:error') && one.stages.includes('gemini:done'));
  const none = await analyze({ gemini: down, twelvelabs: down });
  assert.equal(none.result.outcome, 'unscorable');
  assert.equal(none.result.receipt, null);
});

test('an unreadable file is unscorable, and a broken onStage does not matter', async (t) => {
  t.mock.method(console, 'error', () => {});
  config.analyzer.kind = 'live'; // a developer's .env may say fake
  const result = await analyzeClip({ filePath: import.meta.filename, declaredCategory: 'Weather', onStage: () => { throw new Error('boom'); } });
  assert.equal(result.outcome, 'unscorable');
});
