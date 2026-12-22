const config = require('../config');
const { postJson, TOTAL_TIMEOUT_MS } = require('./http');
const { PROMPT, ANSWER_SCHEMA, parseAnswer } = require('./prompt');

const PROVIDER = 'gemini';

// Gemini 3 notes: temperature, topP, topK and candidateCount are no longer
// accepted, thinkingBudget became thinkingLevel, and the text goes after the
// video. https://aistudio.google.com/docs/whats-new-gemini-3.8?generate-content=true
function buildRequest(proxy) {
  return {
    contents: [{
      role: 'user',
      parts: [
        // The default is 1 frame per second, which can miss a lightning bolt.
        { inlineData: { mimeType: proxy.mimeType, data: proxy.base64 }, videoMetadata: { fps: 2 } },
        { text: PROMPT },
      ],
    }],
    generationConfig: {
      responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: ANSWER_SCHEMA } },
      thinkingConfig: { thinkingLevel: 'medium' },
    },
  };
}

function readReply(reply, model) {
  const blocked = reply.promptFeedback?.blockReason;
  if (blocked) throw new Error(`${PROVIDER} refused the clip (${blocked})`);
  const candidate = reply.candidates?.[0];
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    throw new Error(`${PROVIDER} stopped early (${candidate.finishReason})`);
  }
  const text = (candidate?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  return parseAnswer(text, { provider: PROVIDER, model });
}

// Tries the main model, then the fallback. The receipt names the one that
// answered, because the two can judge the same clip differently.
async function askGemini(proxy, { post = postJson, models = [config.geminiModel, config.geminiFallbackModel] } = {}) {
  if (!config.geminiApiKey) throw new Error('GEMINI_API_KEY is not set');
  const tryModels = [...new Set(models.filter(Boolean))];
  const problems = [];
  for (const model of tryModels) {
    try {
      const reply = await post({
        provider: PROVIDER,
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        headers: { 'x-goog-api-key': config.geminiApiKey },
        secret: config.geminiApiKey,
        body: buildRequest(proxy),
        totalTimeoutMs: TOTAL_TIMEOUT_MS / tryModels.length,
        attemptTimeoutMs: 30_000, // normally answers in about 5 s, but can hang when busy
      });
      return readReply(reply, model);
    } catch (err) {
      problems.push(`${model}: ${err.message}`);
    }
  }
  throw new Error(problems.join('; '));
}

module.exports = { askGemini, buildRequest, readReply };
