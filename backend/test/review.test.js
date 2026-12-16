const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, newWallet, unique } = require('./helpers/app');
const { createReview } = require('../src/clips/review');

async function withReview(t, spec = {}) {
  const h = await createHarness();
  t.after(() => h.close());
  const review = createReview({
    db: h.db, storage: h.storage, config: h.config, matcher: { similarity: h.analyzer.similarity, threshold: h.analyzer.NEAR_DUPLICATE_THRESHOLD },
  });
  const wallet = newWallet();
  const open = unique({ outcome: 'needs_review', ...spec });
  return { h, review, wallet, open, clip: await h.submit(open, wallet) };
}

test('list and show give the reviewer the open clip and its video', async (t) => {
  const { h, review, clip } = await withReview(t);
  await h.submit(unique({ outcome: 'needs_review' }), null);
  assert.deepEqual((await review.list()).map((row) => row.id), [clip.id]);
  const { clip: shown, video } = await review.show(clip.id);
  assert.equal(shown.receipt.agreement, 'conflict');
  assert.ok(require('fs').existsSync(video.path));
});

test('approve sets the score and says a person did it, then the owner claims', async (t) => {
  const { h, review, wallet, clip } = await withReview(t);
  await h.challenge(clip.id, wallet).expect(422);
  await review.approve(clip.id, '8.0');
  assert.equal(h.driver.prepared.length, 0);

  const approved = await h.getClip(clip.id);
  assert.deepEqual([approved.status, approved.score, approved.message], ['scored', 8, null]);
  assert.deepEqual([approved.payout.eligible, approved.payout.lamports], [true, 64_000_000]);
  assert.equal(approved.receipt.review.decision, 'approved');
  assert.equal(approved.receipt.review.scoreX10, 80);
  assert.ok(Date.parse(approved.receipt.review.reviewedAt));
  assert.deepEqual(approved.receipt.steps.at(-1), { label: 'Human review', value: 'A person reviewed this clip and set the score to 8.0.' });

  assert.equal((await h.claim(clip.id, wallet)).body.claim.status, 'confirmed');
  assert.deepEqual(h.driver.landed.map((p) => [p.scoreX10, p.lamports]), [[80, 64_000_000]]);
  await assert.rejects(review.approve(clip.id, '10'), { code: 'not_in_review' });
});

test('a clip is approved once, also under parallel decisions', async (t) => {
  const { h, review, clip } = await withReview(t);
  const results = await Promise.allSettled([review.approve(clip.id, '7'), review.approve(clip.id, '9.5'), review.reject(clip.id, 'no')]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of results.filter((x) => x.status === 'rejected')) assert.equal(r.reason.code, 'not_in_review');
  assert.equal((await h.getClip(clip.id)).receipt.steps.length, 1);
});

test('reject is final, gives the reason and still blocks the file', async (t) => {
  const { h, review, wallet, open, clip } = await withReview(t, { agreement: 'single' });
  await assert.rejects(review.reject(clip.id, '  '), { code: 'invalid_request' });
  await review.reject(clip.id, 'This is a screen recording.');
  const rejected = await h.getClip(clip.id);
  assert.deepEqual([rejected.status, rejected.score, rejected.payout.eligible], ['rejected', null, false]);
  assert.match(rejected.message, /This is a screen recording\./);
  assert.equal(rejected.receipt.review.decision, 'rejected');
  await h.challenge(clip.id, wallet).expect(422);
  await assert.rejects(review.approve(clip.id, '9'), { code: 'not_in_review' });
  assert.equal((await h.submit(open, newWallet())).status, 'duplicate');
});

test('approve repeats the duplicate check', async (t) => {
  // One model was down, so the owner could send the file again, and it scored.
  const { h, review, wallet, open, clip } = await withReview(t, { agreement: 'single' });
  const { analyzeClip } = h.analyzer;
  h.analyzer.analyzeClip = async () => ({ outcome: 'scored', scoreX10: 90, receipt: { agreement: 'exact' }, message: null });
  assert.equal((await h.submit(open, wallet)).status, 'scored');
  h.analyzer.analyzeClip = analyzeClip;
  await assert.rejects(review.approve(clip.id, '9'), { code: 'duplicate' });
  assert.equal((await h.getClip(clip.id)).status, 'needs_review');
});

test('refuses bad scores, demo clips, settled clips and bad ids', async (t) => {
  const { h, review, clip } = await withReview(t);
  for (const score of ['10.1', '-1', '8.55', 'abc', '', undefined, '1e1', 'NaN']) {
    await assert.rejects(review.approve(clip.id, score), { code: 'invalid_request' }, `accepted ${score}`);
  }
  const demo = await h.submit(unique({ outcome: 'needs_review' }), null);
  await assert.rejects(review.approve(demo.id, '9'), { code: 'demo_clip' });
  await assert.rejects(review.reject(demo.id, 'x'), { code: 'demo_clip' });
  const scored = await h.submit(unique(), newWallet());
  await assert.rejects(review.approve(scored.id, '9'), { code: 'not_in_review' });
  await assert.rejects(review.approve('http://x', '9'), { code: 'invalid_id' });

  await review.approve(clip.id, '5.9');
  const low = await h.getClip(clip.id);
  assert.deepEqual([low.status, low.score, low.payout.eligible], ['scored', 5.9, false]);
});
