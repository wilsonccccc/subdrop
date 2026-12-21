import { fetchJsonWithTimeout, normalizeBaseUrl, ProviderError } from './base.mjs';

const DEFAULT_BASE = 'http://127.0.0.1:1234/v1';

export const openaiCompatibleAdapter = {
  id: 'openai-compatible',
  name: 'OpenAI-Compatible',
  recommended: false,
  isLocal: true,
  requiresKey: false,
  requiresBaseUrl: true,
  defaultBaseUrl: DEFAULT_BASE,
  defaultModel: 'local-model',
  models: ['local-model'],
  envVars: ['OPENAI_COMPAT_BASE_URL'],
  notesKo: 'LM Studio, vLLM, OpenRouter 등 호환 엔드포인트 연결.',
  notesEn: 'Connect LM Studio, vLLM, OpenRouter, or any OpenAI-compatible endpoint.',

  async generate({ prompt, model, apiKey, baseUrl, signal, timeoutMs }) {
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    const headers = { 'Content-Type': 'application/json' };
    const key = String(apiKey || '').trim();
    if (key) headers.Authorization = `Bearer ${key}`;

    const data = await fetchJsonWithTimeout(
      `${base}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: model || this.defaultModel,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
        }),
      },
      { provider: 'openai-compatible', signal, timeoutMs }
    );
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('OpenAI-compatible endpoint returned empty completion.', { provider: 'openai-compatible' });
    return text;
  },

  async testConnection({ apiKey, baseUrl, model } = {}) {
    const t0 = Date.now();
    const out = await this.generate({
      prompt: 'Reply with OK.',
      model: model || this.defaultModel,
      apiKey,
      baseUrl,
      timeoutMs: 12000,
    });
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    return {
      ok: Boolean(out),
      provider: 'openai-compatible',
      model: model || this.defaultModel,
      isLocal: /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/.test(base),
      latencyMs: Date.now() - t0,
      detail: `Endpoint verified at ${base} (${model || this.defaultModel})`,
    };
  },
};
