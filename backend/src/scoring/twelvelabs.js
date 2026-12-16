const config = require('../config');
const { postJson } = require('./http');
const { PROMPT, ANSWER_SCHEMA, parseAnswer } = require('./prompt');

const PROVIDER = 'twelvelabs';

// https://docs.twelvelabs.io/v1.3/api-reference/analyze-videos/sync-analysis.md
function buildRequest(proxy, model) {
  return {
    model_name: model,
    video: { type: 'base64_string', base64_string: proxy.base64 },
    prompt: PROMPT,
    temperature: 0,
    stream: false,
    response_format: { type: 'json_schema', json_schema: ANSWER_SCHEMA },
  };
}

function readReply(reply, model) {
  if (reply.finish_reason && reply.finish_reason !== 'stop') {
    throw new Error(`${PROVIDER} stopped early (${reply.finish_reason})`);
  }
  return parseAnswer(reply.data, { provider: PROVIDER, model });
}

async function askTwelveLabs(proxy) {
  if (!config.twelvelabsApiKey) throw new Error('TWELVELABS_API_KEY is not set');
  const reply = await postJson({
    provider: PROVIDER,
    url: 'https://api.twelvelabs.io/v1.3/analyze',
    headers: { 'x-api-key': config.twelvelabsApiKey },
    secret: config.twelvelabsApiKey,
    body: buildRequest(proxy, config.twelvelabsModel),
  });
  return readReply(reply, config.twelvelabsModel);
}

module.exports = { askTwelveLabs, buildRequest, readReply };
