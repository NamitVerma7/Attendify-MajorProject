const env = require('../config/env');
const logger = require('../utils/logger');

const callGeminiApi = async (systemPrompt, userPrompt) => {
  const model = env.AI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(env.AI_API_KEY)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 450,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Empty response from Gemini API');
    return text.trim();
  } finally {
    clearTimeout(timeout);
  }
};

const callOpenAiApi = async (systemPrompt, userPrompt) => {
  const model = env.AI_MODEL || 'gpt-4o-mini';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.AI_API_KEY}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 450,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OpenAI API HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error('Empty response from OpenAI API');
    return text.trim();
  } finally {
    clearTimeout(timeout);
  }
};

const generateLlmCompletion = async ({ systemPrompt, userPrompt }) => {
  if (!env.AI_API_KEY) {
    return { usedLlm: false, text: null };
  }

  try {
    const provider = String(env.AI_PROVIDER || 'gemini').toLowerCase();
    const text =
      provider === 'openai'
        ? await callOpenAiApi(systemPrompt, userPrompt)
        : await callGeminiApi(systemPrompt, userPrompt);

    return { usedLlm: true, text };
  } catch (err) {
    logger.warn('External LLM call failed; falling back to deterministic data summary', {
      provider: env.AI_PROVIDER,
      error: err.message,
    });
    return { usedLlm: false, text: null };
  }
};

module.exports = {
  generateLlmCompletion,
};

