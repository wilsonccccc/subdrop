export class ProviderError extends Error {
  constructor(message, { provider = 'unknown', status = 500, code = 'provider_error' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = status;
    this.code = code;
  }
}

export function normalizeBaseUrl(rawUrl, fallback = '') {
  const s = String(rawUrl || fallback || '').trim();
  if (!s) return '';
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    throw new ProviderError(`Invalid base URL: ${s}`, { status: 400, code: 'invalid_url' });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ProviderError('Base URL must use http:// or https://', { status: 400, code: 'invalid_url' });
  }
  if (parsed.username || parsed.password) {
    throw new ProviderError('Base URL must not contain embedded credentials', { status: 400, code: 'invalid_url' });
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    throw new ProviderError('Cloud metadata addresses are blocked', { status: 400, code: 'blocked_url' });
  }
  return parsed.toString().replace(/\/+$/, '');
}

export async function fetchJsonWithTimeout(url, options = {}, { provider = 'http', signal, timeoutMs = 120000 } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error(`${provider} timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
  const onAbort = () => ac.abort(signal?.reason || new Error('Job cancelled'));
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, { ...options, signal: ac.signal });
    const text = await res.text();
    if (!res.ok) {
      let detail = text.slice(0, 320);
      try {
        const parsed = JSON.parse(text);
        detail = parsed?.error?.message || parsed?.error || parsed?.message || detail;
      } catch {
        // keep text snippet
      }
      throw new ProviderError(`${provider} HTTP ${res.status}: ${String(detail).slice(0, 260)}`, {
        provider,
        status: res.status,
        code: res.status === 401 || res.status === 403 ? 'auth_error' : 'http_error',
      });
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError(`${provider} returned invalid JSON`, { provider, status: 502, code: 'bad_json' });
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (signal?.aborted) throw new Error('Job cancelled');
    throw new ProviderError(`${provider} request failed: ${err?.message || String(err)}`, {
      provider,
      status: 502,
      code: err?.name === 'AbortError' ? 'timeout' : 'network_error',
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
