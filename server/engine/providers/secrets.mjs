import fs from 'node:fs';
import path from 'node:path';
import { ensureDataDirs, resolveDataDir } from '../../config.mjs';
import { validateAiBaseUrl } from '../../security.mjs';

const VALID_PROVIDERS = new Set([
  '',
  'auto',
  'claude-cli',
  'anthropic',
  'openai',
  'gemini',
  'ollama',
  'openai-compatible',
  'mock',
]);

const VALID_KEY_PROVIDERS = ['anthropic', 'openai', 'gemini', 'openai-compatible'];
const VALID_BASE_PROVIDERS = ['anthropic', 'openai', 'gemini', 'ollama', 'openai-compatible'];
const VALID_STT_PROVIDERS = new Set(['auto', 'mlx', 'faster-whisper', 'whisper-cpp', 'openai-stt', 'mock']);

function configPathFor(dataDir) {
  return path.join(resolveDataDir(dataDir), 'ai-config.json');
}

export function maskSecret(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function loadStoredAiConfig(dataDir) {
  const p = configPathFor(dataDir);
  if (!fs.existsSync(p)) {
    return { provider: '', models: {}, taskModels: {}, keys: {}, baseUrls: {}, stt: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return {
      provider: typeof parsed.provider === 'string' ? parsed.provider : '',
      models: parsed.models && typeof parsed.models === 'object' ? parsed.models : {},
      taskModels: parsed.taskModels && typeof parsed.taskModels === 'object' ? parsed.taskModels : {},
      keys: parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : {},
      baseUrls: parsed.baseUrls && typeof parsed.baseUrls === 'object' ? parsed.baseUrls : {},
      stt: parsed.stt && typeof parsed.stt === 'object' ? {
        // Never load executable/model paths from stored config (env/CLI only).
        provider: VALID_STT_PROVIDERS.has(parsed.stt.provider) ? parsed.stt.provider : 'auto',
        model: typeof parsed.stt.model === 'string' ? parsed.stt.model : '',
        baseUrl: typeof parsed.stt.baseUrl === 'string' ? parsed.stt.baseUrl : '',
        apiKey: typeof parsed.stt.apiKey === 'string' ? parsed.stt.apiKey : '',
      } : {},
    };
  } catch {
    return { provider: '', models: {}, taskModels: {}, keys: {}, baseUrls: {}, stt: {} };
  }
}

/**
 * Stores BYO AI settings locally in ~/.subdrop/ai-config.json with POSIX file mode 0600.
 * Executable and local model paths are intentionally NOT accepted from HTTP or stored here.
 */
export function saveStoredAiConfig(patch = {}, dataDir) {
  const dir = resolveDataDir(dataDir);
  ensureDataDirs(dir);
  const current = loadStoredAiConfig(dir);

  if (patch.provider !== undefined) {
    const prov = String(patch.provider || '').trim().toLowerCase();
    if (!VALID_PROVIDERS.has(prov)) throw new Error(`Unsupported provider: ${prov}`);
    current.provider = prov === 'auto' ? '' : prov;
  }

  if (patch.models && typeof patch.models === 'object') {
    for (const [k, v] of Object.entries(patch.models)) {
      if (VALID_PROVIDERS.has(k) && k && k !== 'auto') {
        current.models[k] = String(v || '').trim().slice(0, 120);
      }
    }
  }

  if (patch.taskModels && typeof patch.taskModels === 'object') {
    for (const task of ['translate', 'summary', 'qa', 'motion']) {
      if (patch.taskModels[task] !== undefined) {
        current.taskModels[task] = String(patch.taskModels[task] || '').trim().slice(0, 120);
      }
    }
  }

  const incomingBaseUrls = patch.baseUrls && typeof patch.baseUrls === 'object' ? patch.baseUrls : {};
  const incomingKeys = patch.keys && typeof patch.keys === 'object' ? patch.keys : {};

  // SECURITY (R2 / VERIFY A2): Record base URLs first; if a provider's base URL changes
  // and no replacement key is provided in the same request, DELETE the stored key immediately!
  const defaultBases = {
    anthropic: 'https://api.anthropic.com',
    openai: 'https://api.openai.com/v1',
    gemini: 'https://generativelanguage.googleapis.com',
    ollama: 'http://127.0.0.1:11434',
    'openai-compatible': '',
  };
  for (const k of VALID_BASE_PROVIDERS) {
    if (incomingBaseUrls[k] === undefined) continue;
    const rawVal = String(incomingBaseUrls[k] || '').trim();
    const prevEffective = (current.baseUrls[k] || defaultBases[k] || '').replace(/\/+$/, '');
    const nextEffective = (rawVal ? validateAiBaseUrl(rawVal) : (defaultBases[k] || '')).replace(/\/+$/, '');
    if (!rawVal) {
      delete current.baseUrls[k];
    } else {
      current.baseUrls[k] = nextEffective;
    }
    const rawNewKey = incomingKeys[k] !== undefined ? String(incomingKeys[k] || '').trim() : '';
    const suppliedRealKey = rawNewKey && !rawNewKey.includes('••••');
    if (nextEffective !== prevEffective && !suppliedRealKey) {
      delete current.keys[k];
    }
  }

  if (patch.keys && typeof patch.keys === 'object') {
    for (const k of VALID_KEY_PROVIDERS) {
      if (patch.keys[k] === undefined) continue;
      const val = String(patch.keys[k] || '').trim();
      if (val.includes('••••')) continue;
      if (val === '') delete current.keys[k];
      else current.keys[k] = val.slice(0, 512);
    }
  }

  if (patch.stt && typeof patch.stt === 'object') {
    // Reject any attempt to store executable/model paths via HTTP/config.
    if (patch.stt.provider !== undefined) {
      const sp = String(patch.stt.provider || 'auto').trim().toLowerCase();
      if (!VALID_STT_PROVIDERS.has(sp)) throw new Error(`Unsupported STT provider: ${sp}`);
      current.stt.provider = sp;
    }
    if (patch.stt.model !== undefined) {
      const m = String(patch.stt.model || '').trim().slice(0, 120);
      // Reject filesystem paths in model identifier (use WHISPER_CPP_MODEL env instead)
      if (/^(\/|[A-Za-z]:\\|\.\.)/.test(m)) {
        throw new Error('Local model file paths must be set via WHISPER_CPP_MODEL env var, not HTTP.');
      }
      current.stt.model = m;
    }
    if (patch.stt.baseUrl !== undefined) {
      const bu = String(patch.stt.baseUrl || '').trim();
      const prevSttBase = String(current.stt.baseUrl || '').replace(/\/+$/, '');
      const nextSttBase = (bu ? validateAiBaseUrl(bu) : '').replace(/\/+$/, '');
      current.stt.baseUrl = nextSttBase;
      const rawNewSttKey = patch.stt.apiKey !== undefined ? String(patch.stt.apiKey || '').trim() : '';
      const suppliedRealSttKey = rawNewSttKey && !rawNewSttKey.includes('••••');
      if (nextSttBase !== prevSttBase && !suppliedRealSttKey) {
        delete current.stt.apiKey;
      }
    }
    if (patch.stt.apiKey !== undefined) {
      const key = String(patch.stt.apiKey || '').trim();
      if (!key.includes('••••')) {
        current.stt.apiKey = key.slice(0, 512);
      }
    }
  }

  const p = configPathFor(dir);
  fs.writeFileSync(p, JSON.stringify(current, null, 2) + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(p, 0o600);
  } catch {
    // ignore on platforms without POSIX chmod
  }
  return current;
}
