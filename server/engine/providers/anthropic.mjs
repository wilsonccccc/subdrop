import { fetchJsonWithTimeout, normalizeBaseUrl, ProviderError } from './base.mjs';

const DEFAULT_BASE = 'https://api.anthropic.com';

export const anthropicAdapter = {
  id: 'anthropic',
  name: 'Anthropic API',
  recommended: false,
  isLocal: false,
  requiresKey: true,
  requiresBaseUrl: false,
  defaultBaseUrl: DEFAULT_BASE,
  defaultModel: 'claude-sonnet-4-5',
  models: ['claude-sonnet-4-5', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
  envVars: ['ANTHROPIC_API_KEY'],
  notesKo: 'Claude CLI 대신 직접 Anthropic API 키로 연결합니다.',
  notesEn: 'Direct Anthropic Messages API using your personal API key.',

  async generate({ prompt, model, apiKey, baseUrl, signal, timeoutMs }) {
    const key = String(apiKey || '').trim();
    if (!key) {
      throw new ProviderError('Missing Anthropic API key.', { provider: 'anthropic', status: 400, code: 'missing_key' });
    }
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    const data = await fetchJsonWithTimeout(
      `${base}/v1/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: model || this.defaultModel,
          max_tokens: 4096,
          messages: [{ role: 'user', content: prompt }],
        }),
      },
      { provider: 'anthropic', signal, timeoutMs }
    );
    const text = (data?.content || []).map((c) => c?.text || '').join('');
    if (!text) throw new ProviderError('Anthropic returned empty content.', { provider: 'anthropic' });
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
      provider: 'anthropic',
      model: model || this.defaultModel,
      isLocal: false,
      latencyMs: Date.now() - t0,
      detail: `Anthropic API verified (${model || this.defaultModel})`,
    };
  },
};
