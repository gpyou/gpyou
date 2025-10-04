#!/usr/bin/env node

const GATEWAY_BASE = process.env.GATEWAY_BASE || 'http://127.0.0.1:8787';
const API_KEY = process.env.API_KEY || 'sk_dev_ChangeMe';
const MODEL = process.argv[2] || process.env.MODEL || 'gpt-4o-mini';
const prompt = process.env.PROMPT || 'Reply with the phrase "smoke test ok".';

async function main() {
  const endpoint = new URL('/v1/chat/completions', GATEWAY_BASE).toString();
  const payload = {
    model: MODEL,
    stream: true,
    max_tokens: 128,
    messages: [
      { role: 'system', content: 'You are a concise assistant.' },
      { role: 'user', content: prompt },
    ],
  };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream, application/json',
      authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    console.error('[llm_stream] request failed', resp.status, text.slice(0, 200));
    process.exit(1);
  }

  if (!resp.body) {
    console.error('[llm_stream] response body missing');
    process.exit(1);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let output = '';
  let doneSeen = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';
    for (const frame of frames) {
      const line = frame.split('\n').find((l) => l.startsWith('data:'));
      if (!line) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      if (payload === '[DONE]') {
        doneSeen = true;
        continue;
      }
      try {
        const parsed = JSON.parse(payload);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (typeof delta === 'string') {
          output += delta;
        }
      } catch {
        // ignore malformed chunks
      }
    }
  }

  if (!doneSeen) {
    console.error('[llm_stream] did not receive [DONE] sentinel');
    process.exit(1);
  }
  if (!output.trim()) {
    console.error('[llm_stream] empty assistant output');
    process.exit(1);
  }
  if (!/smoke test ok/i.test(output)) {
    console.error('[llm_stream] expected phrase not found in output:', output);
    process.exit(1);
  }

  console.log('[llm_stream] success:', output.trim());
}

main().catch((err) => {
  console.error('[llm_stream] error', err);
  process.exit(1);
});
