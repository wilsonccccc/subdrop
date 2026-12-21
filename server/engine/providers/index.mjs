import { execFileSync } from 'node:child_process';
import { getServerConfig } from '../../config.mjs';
import { validateAiBaseUrl } from '../../security.mjs';
import { buildCleanClaudeEnv, claudeCliAdapter } from './claude-cli.mjs';
import { anthropicAdapter } from './anthropic.mjs';
import { openaiAdapter } from './openai.mjs';
import { geminiAdapter } from './gemini.mjs';
import { ollamaAdapter } from './ollama.mjs';
import { openaiCompatibleAdapter } from './openai-compatible.mjs';
import { loadStoredAiConfig, maskSecret, saveStoredAiConfig } from './secrets.mjs';

export const ADAPTERS = {
  'claude-cli': claudeCliAdapter,
  anthropic: anthropicAdapter,
  openai: openaiAdapter,
  gemini: geminiAdapter,
  ollama: ollamaAdapter,
  'openai-compatible': openaiCompatibleAdapter,
};

export const PROVIDER_IDS = Object.keys(ADAPTERS);

export const STT_BACKENDS = [
  { id: 'auto', name: 'Auto (mlx-whisper / faster-whisper)', nameKo: '자동 (mlx-whisper / faster-whisper)', isLocal: true },
  { id: 'mlx', name: 'mlx-whisper (Apple Silicon)', nameKo: 'mlx-whisper (Apple Silicon)', isLocal: true },
  { id: 'faster-whisper', name: 'faster-whisper (CPU / Linux / Windows)', nameKo: 'faster-whisper (CPU / Linux / Windows)', isLocal: true },
  { id: 'whisper-cpp', name: 'whisper.cpp (env WHISPER_CPP_BIN)', nameKo: 'whisper.cpp (환경변수 WHISPER_CPP_BIN)', isLocal: true },
  { id: 'openai-stt', name: 'OpenAI-compatible STT', nameKo: 'OpenAI 호환 STT', isLocal: false },
];

function cleanEnvApiKey(id, val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (id === 'anthropic' && s.startsWith('sk-ant-usr-')) return '';
  return s;
}

let _autoDetectCache = { ts: 0, value: null };

/**
 * Probes local Ollama using native fetch (never curl) with strict URL validation (VERIFY A14).
 */
export async function probeOllama(rawBaseUrl = 'http://127.0.0.1:11434') {
  try {
    const safeBase = validateAiBaseUrl(rawBaseUrl);
    const res = await fetch(`${safeBase}/api/tags`, { signal: AbortSignal.timeout(500) });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.models) ? { base: safeBase, models: data.models } : null;
  } catch {
    return null;
  }
}

export async function detectAutoAiProvider(stored = {}, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && _autoDetectCache.value && now - _autoDetectCache.ts < 45000) {
    return _autoDetectCache.value;
  }

  let result = { provider: 'claude-cli', source: 'default' };
  const cfg = getServerConfig();

  if (process.env.NODE_ENV !== 'test') {
    try {
      const statusOut = execFileSync(cfg.claudeBin || 'claude', ['auth', 'status'], {
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: buildCleanClaudeEnv(),
      });
      const parsed = JSON.parse(statusOut || '{}');
      if (parsed.loggedIn) {
        result = { provider: 'claude-cli', source: 'claude-cli', authMethod: parsed.authMethod || 'cli' };
        _autoDetectCache = { ts: now, value: result };
        return result;
      }
    } catch {
      // continue
    }

    const ollamaHit = await probeOllama(stored.baseUrls?.ollama || process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434');
    if (ollamaHit) {
      result = { provider: 'ollama', source: 'ollama', baseUrl: ollamaHit.base };
      _autoDetectCache = { ts: now, value: result };
      return result;
    }
  }

  const keyChecks = [
    ['anthropic', stored.keys?.anthropic || cleanEnvApiKey('anthropic', process.env.ANTHROPIC_API_KEY)],
    ['openai', stored.keys?.openai || cleanEnvApiKey('openai', process.env.OPENAI_API_KEY)],
    ['gemini', stored.keys?.gemini || cleanEnvApiKey('gemini', process.env.GEMINI_API_KEY)],
    ['openai-compatible', stored.keys?.['openai-compatible'] || cleanEnvApiKey('openai-compatible', process.env.OPENAI_COMPAT_API_KEY)],
  ];
  for (const [id, key] of keyChecks) {
    if (key) {
      result = { provider: id, source: 'api-key' };
      break;
    }
  }

  _autoDetectCache = { ts: now, value: result };
  return result;
}

export async function resolveEffectiveAiConfig({ providerOverride, modelOverride, task, dataDir } = {}) {
  const stored = loadStoredAiConfig(dataDir);
  const cfg = getServerConfig();
  const envExplicit = String(process.env.LLM_PROVIDER || '').toLowerCase();
  let provider = String(providerOverride || '').toLowerCase();
  let autoDetected = null;

  if (!provider) {
    if (envExplicit === 'mock') provider = 'mock';
    else if (stored.provider && ADAPTERS[stored.provider]) provider = stored.provider;
    else if (envExplicit && ADAPTERS[envExplicit]) provider = envExplicit;
    else {
      autoDetected = await detectAutoAiProvider(stored);
      provider = autoDetected.provider || 'claude-cli';
    }
  }

  const adapter = ADAPTERS[provider] || null;
  const envKeyMap = {
    anthropic: cleanEnvApiKey('anthropic', process.env.ANTHROPIC_API_KEY),
    openai: cleanEnvApiKey('openai', process.env.OPENAI_API_KEY),
    gemini: cleanEnvApiKey('gemini', process.env.GEMINI_API_KEY),
    'openai-compatible': cleanEnvApiKey('openai-compatible', process.env.OPENAI_COMPAT_API_KEY),
  };
  const envBaseMap = {
    anthropic: process.env.ANTHROPIC_BASE_URL || '',
    openai: process.env.OPENAI_BASE_URL || '',
    gemini: process.env.GEMINI_BASE_URL || '',
    ollama: process.env.OLLAMA_BASE_URL || '',
    'openai-compatible': process.env.OPENAI_COMPAT_BASE_URL || '',
  };

  const taskModel = task && stored.taskModels?.[task] ? String(stored.taskModels[task]).trim() : '';
  const providerModel = stored.models?.[provider] ? String(stored.models[provider]).trim() : '';
  const defaultModel = provider === 'claude-cli' ? cfg.claudeModel || 'sonnet' : adapter?.defaultModel || '';
  const defaultBase = (adapter?.defaultBaseUrl || '').replace(/\/+$/, '');
  const envBase = (envBaseMap[provider] || '').replace(/\/+$/, '');
  const storedBase = (stored.baseUrls?.[provider] || '').replace(/\/+$/, '');
  const effectiveBase = (storedBase || envBase || defaultBase).replace(/\/+$/, '');

  // SECURITY (R2 / VERIFY A2): Never pair an environment API key with a non-default stored baseUrl!
  const allowEnvKey = !storedBase || storedBase === defaultBase || (envBase && storedBase === envBase);
  const apiKey = stored.keys?.[provider] || (allowEnvKey ? envKeyMap[provider] : '') || '';

  return {
    provider,
    adapter,
    model: String(modelOverride || taskModel || providerModel || defaultModel).trim(),
    apiKey,
    baseUrl: effectiveBase,
    autoDetected,
    stored,
  };
}

export function getEffectiveSttConfig(dataDir) {
  const stored = loadStoredAiConfig(dataDir);
  const cfg = getServerConfig();
  const envMock = String(process.env.WHISPER_PROVIDER || '').toLowerCase() === 'mock';
  const defaultSttBase = 'https://api.openai.com/v1';
  const envSttBase = String(process.env.OPENAI_STT_BASE_URL || '').replace(/\/+$/, '');
  const storedSttBase = String(stored.stt?.baseUrl || '').replace(/\/+$/, '');
  const effectiveBase = (storedSttBase || envSttBase || defaultSttBase).replace(/\/+$/, '');
  const allowEnvSttKey = !storedSttBase || storedSttBase === defaultSttBase || (envSttBase && storedSttBase === envSttBase);
  return {
    provider: envMock ? 'mock' : stored.stt?.provider || process.env.WHISPER_PROVIDER || cfg.whisperProvider || 'auto',
    model: stored.stt?.model || process.env.WHISPER_MODEL || cfg.whisperModel,
    baseUrl: effectiveBase,
    apiKey: stored.stt?.apiKey || (allowEnvSttKey ? (process.env.OPENAI_STT_API_KEY || process.env.OPENAI_API_KEY || '') : ''),
    // Executable & GGML model paths come strictly from env/CLI, never from HTTP or stored config (VERIFY A1).
    whisperCppBin: cfg.whisperCppBin,
    whisperCppModelConfigured: Boolean(cfg.whisperCppModel),
  };
}

export async function getPublicAiConfig(dataDir) {
  const stored = loadStoredAiConfig(dataDir);
  const active = await resolveEffectiveAiConfig({ dataDir });
  const stt = getEffectiveSttConfig(dataDir);
  const envKeys = {
    anthropic: cleanEnvApiKey('anthropic', process.env.ANTHROPIC_API_KEY),
    openai: cleanEnvApiKey('openai', process.env.OPENAI_API_KEY),
    gemini: cleanEnvApiKey('gemini', process.env.GEMINI_API_KEY),
    'openai-compatible': cleanEnvApiKey('openai-compatible', process.env.OPENAI_COMPAT_API_KEY),
  };
  const envBases = {
    anthropic: process.env.ANTHROPIC_BASE_URL || '',
    openai: process.env.OPENAI_BASE_URL || '',
    gemini: process.env.GEMINI_BASE_URL || '',
    ollama: process.env.OLLAMA_BASE_URL || '',
    'openai-compatible': process.env.OPENAI_COMPAT_BASE_URL || '',
  };

  const providers = PROVIDER_IDS.map((id) => {
    const a = ADAPTERS[id];
    const keyVal = stored.keys?.[id] || envKeys[id] || '';
    return {
      id: a.id,
      name: a.name,
      recommended: Boolean(a.recommended),
      isLocal: Boolean(a.isLocal),
      requiresKey: Boolean(a.requiresKey),
      requiresBaseUrl: Boolean(a.requiresBaseUrl),
      defaultModel: a.defaultModel,
      models: a.models,
      selectedModel: stored.models?.[id] || a.defaultModel,
      defaultBaseUrl: a.defaultBaseUrl || '',
      baseUrl: stored.baseUrls?.[id] || envBases[id] || a.defaultBaseUrl || '',
      hasKey: Boolean(keyVal),
      maskedKey: maskSecret(keyVal),
      notesKo: a.notesKo,
      notesEn: a.notesEn,
      storageNote: 'stored locally, file mode 0600',
    };
  });

  return {
    activeProvider: active.provider,
    selectionMode: stored.provider ? 'manual' : 'auto',
    autoDetected: active.autoDetected || await detectAutoAiProvider(stored),
    recommendedProvider: 'claude-cli',
    taskModels: stored.taskModels || { translate: '', summary: '', qa: '', motion: '' },
    providers,
    stt: {
      provider: stt.provider,
      model: stt.model,
      baseUrl: stt.baseUrl,
      hasKey: Boolean(stt.apiKey),
      maskedKey: maskSecret(stt.apiKey),
      whisperCppModelConfigured: stt.whisperCppModelConfigured,
      backends: STT_BACKENDS,
    },
  };
}

export async function updateAiConfig(patch, dataDir) {
  saveStoredAiConfig(patch, dataDir);
  _autoDetectCache = { ts: 0, value: null };
  return getPublicAiConfig(dataDir);
}

export async function generateWithProvider({ prompt, task, providerOverride, modelOverride, signal, timeoutMs, dataDir } = {}) {
  const resolved = await resolveEffectiveAiConfig({ providerOverride, modelOverride, task, dataDir });
  if (resolved.provider === 'mock') {
    throw new Error('Mock provider invoked directly via generateWithProvider');
  }
  if (!resolved.adapter) {
    throw new Error(`Unsupported LLM provider: ${resolved.provider}`);
  }
  return resolved.adapter.generate({
    prompt,
    model: resolved.model,
    apiKey: resolved.apiKey,
    baseUrl: resolved.baseUrl,
    signal,
    timeoutMs,
  });
}

/**
 * Tests a provider connection WITHOUT ever sending a stored/env API key to a caller-supplied baseUrl (VERIFY A2).
 */
export async function testProviderConnection({ provider, model, apiKey, baseUrl, dataDir } = {}) {
  const resolved = await resolveEffectiveAiConfig({ providerOverride: provider, modelOverride: model, dataDir });
  const target = String(provider || resolved.provider || 'claude-cli').toLowerCase();
  if (target === 'mock') {
    return { ok: true, provider: 'mock', model: model || 'mock', isLocal: true, latencyMs: 1, detail: 'Deterministic mock LLM active.' };
  }
  const adapter = ADAPTERS[target];
  if (!adapter) {
    return { ok: false, provider: target, model: model || '', isLocal: false, latencyMs: 0, detail: `Unknown provider: ${target}` };
  }

  const providedKey = apiKey && !String(apiKey).includes('••••') ? String(apiKey).trim() : '';
  const storedOrDefaultBase = (resolved.baseUrl || adapter.defaultBaseUrl || '').replace(/\/+$/, '');
  let targetBase = storedOrDefaultBase;
  let baseUrlChanged = false;

  if (baseUrl !== undefined && String(baseUrl).trim() !== '') {
    targetBase = validateAiBaseUrl(String(baseUrl).trim());
    baseUrlChanged = targetBase !== storedOrDefaultBase;
  }

  // SECURITY (VERIFY A2): Never reuse a stored/env API key when caller overrides baseUrl.
  if (baseUrlChanged && adapter.requiresKey && !providedKey) {
    return {
      ok: false,
      provider: target,
      model: model || resolved.model,
      isLocal: false,
      latencyMs: 0,
      detail: 'API key is required in the same request when testing a custom baseUrl (stored keys are never sent to a caller-supplied URL).',
    };
  }
  const effectiveKey = baseUrlChanged ? providedKey : (providedKey || resolved.apiKey);

  try {
    return await adapter.testConnection({
      model: model || resolved.model,
      apiKey: effectiveKey,
      baseUrl: targetBase,
    });
  } catch (err) {
    return {
      ok: false,
      provider: target,
      model: model || resolved.model,
      isLocal: Boolean(adapter.isLocal),
      latencyMs: 0,
      detail: err?.message || String(err),
    };
  }
}
