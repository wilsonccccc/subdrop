import { fetchJsonWithTimeout, normalizeBaseUrl, ProviderError } from './base.mjs';

const DEFAULT_BASE = 'http://127.0.0.1:11434';

export const ollamaAdapter = {
  id: 'ollama',
  name: 'Ollama',
  recommended: false,
  isLocal: true,
  requiresKey: false,
  requiresBaseUrl: true,
  defaultBaseUrl: DEFAULT_BASE,
  defaultModel: 'qwen2.5:14b',
  models: ['qwen2.5:14b', 'llama3.1:8b', 'gemma3:12b'],
  envVars: ['OLLAMA_BASE_URL'],
  notesKo: '외부 전송 없이 내 컴퓨터 Ollama 모델만 사용해요.',
  notesEn: '100% local execution via Ollama; nothing leaves your machine.',

  async generate({ prompt, model, baseUrl, signal, timeoutMs }) {
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    const data = await fetchJsonWithTimeout(
      `${base}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model || this.defaultModel,
          messages: [{ role: 'user', content: prompt }],
          stream: false,
        }),
      },
      { provider: 'ollama', signal, timeoutMs }
    );
    const text = data?.message?.content;
    if (!text) throw new ProviderError('Ollama returned empty response.', { provider: 'ollama' });
    return text;
  },

  async testConnection({ baseUrl, model } = {}) {
    const t0 = Date.now();
    const base = normalizeBaseUrl(baseUrl, DEFAULT_BASE);
    const tags = await fetchJsonWithTimeout(`${base}/api/tags`, { method: 'GET' }, { provider: 'ollama', timeoutMs: 6000 });
    const installed = (tags?.models || []).map((m) => m.name);
    const chosen = model || this.defaultModel;
    return {
      ok: true,
      provider: 'ollama',
      model: chosen,
      isLocal: true,
      latencyMs: Date.now() - t0,
      detail: installed.length
        ? `Ollama ready at ${base} · models: ${installed.slice(0, 4).join(', ')}`
        : `Ollama reachable at ${base} (run \`ollama pull ${chosen}\` if missing)`,
    };
  },
};
