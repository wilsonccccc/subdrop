import { fetchJsonWithTimeout, normalizeBaseUrl, ProviderError } from './base.mjs';

const DEFAULT_BASE = 'https://api.openai.com/v1';

export const openaiAdapter = {
  id: 'openai',
  name: 'OpenAI API',
  recommended: false,
  isLocal: false,
  requiresKey: true,
  requiresBaseUrl: false,
  defaultBaseUrl: DEFAULT_BASE,
  defaultModel: 'gpt-4o-mini',
  models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  envVars: ['OPENAI_API_KEY'],
  notesKo: 'OpenAI Chat Completions API 연동.',
  notesEn: 'Official OpenAI API with per-task model selection.',

  async generate({ prompt, model, apiKey, baseUrl, signal, timeoutMs }) {
    const key = String(apiKey || '').trim();
    if (!key) {
      throw new ProviderError('Missing OpenAI API key.', { provider: 'openai', status: 400, code: 'missing_key' });
    }
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    const data = await fetchJsonWithTimeout(
      `${base}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: model || this.defaultModel,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.2,
        }),
      },
      { provider: 'openai', signal, timeoutMs }
    );
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('OpenAI returned empty completion.', { provider: 'openai' });
    return text;
  },

  async testConnection({ apiKey, baseUrl, model } = {}) {
    const t0 = Date.now();
    const out = await this.generate({
      prompt: 'Reply with OK.',
      model: model || this.defaultModel,
      apiKey,
      baseUrl,
      timeoutMs: 15000,
    });
    return {
      ok: Boolean(out),
      provider: 'openai',
      model: model || this.defaultModel,
      isLocal: false,
      latencyMs: Date.now() - t0,
      detail: `OpenAI API verified (${model || this.defaultModel})`,
    };
  },
};
