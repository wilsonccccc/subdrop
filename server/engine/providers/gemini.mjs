import { fetchJsonWithTimeout, normalizeBaseUrl, ProviderError } from './base.mjs';

const DEFAULT_BASE = 'https://generativelanguage.googleapis.com';

export const geminiAdapter = {
  id: 'gemini',
  name: 'Google Gemini API',
  recommended: false,
  isLocal: false,
  requiresKey: true,
  requiresBaseUrl: false,
  defaultBaseUrl: DEFAULT_BASE,
  defaultModel: 'gemini-2.5-flash',
  models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  envVars: ['GEMINI_API_KEY'],
  notesKo: 'Google Gemini REST API (헤더 인증 x-goog-api-key 사용).',
  notesEn: 'Google Gemini REST API authenticated via x-goog-api-key header.',

  async generate({ prompt, model, apiKey, baseUrl, signal, timeoutMs }) {
    const key = String(apiKey || '').trim();
    if (!key) {
      throw new ProviderError('Missing Gemini API key.', { provider: 'gemini', status: 400, code: 'missing_key' });
    }
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    const chosenModel = model || this.defaultModel;
    // Send API key strictly in header, never in URL query string (VERIFY LOW).
    const url = `${base}/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent`;
    const data = await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      },
      { provider: 'gemini', signal, timeoutMs }
    );
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('');
    if (!text) throw new ProviderError('Gemini returned empty candidates.', { provider: 'gemini' });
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
      provider: 'gemini',
      model: model || this.defaultModel,
      isLocal: false,
      latencyMs: Date.now() - t0,
      detail: `Gemini API verified (${model || this.defaultModel})`,
    };
  },
};
