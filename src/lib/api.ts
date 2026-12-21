export function getSessionToken(): string {
  if (typeof document === 'undefined') return '';
  const meta = document.querySelector('meta[name="subdrop-token"]');
  return meta?.getAttribute('content') || '';
}

export function isStaticDemoMode(): boolean {
  return Boolean((window as unknown as { __SUBDROP_DEMO__?: unknown }).__SUBDROP_DEMO__);
}

export function mediaUrlWithToken(rawPath: string): string {
  if (!rawPath) return '';
  if (isStaticDemoMode()) return rawPath;
  const tok = getSessionToken();
  if (!tok || !rawPath.startsWith('/api/')) return rawPath;
  const sep = rawPath.includes('?') ? '&' : '?';
  return `${rawPath}${sep}token=${encodeURIComponent(tok)}`;
}

export async function apiFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const demo = (window as unknown as { __SUBDROP_DEMO__?: { handle: (u: string, o?: RequestInit) => Promise<T> } }).__SUBDROP_DEMO__;
  if (demo) return demo.handle(url, options);

  const headers = new Headers(options.headers || {});
  const tok = getSessionToken();
  if (tok) headers.set('X-Subdrop-Token', tok);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data)
      ? String((data as { error: unknown }).error)
      : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function downloadWithToken(url: string, filename: string) {
  if (isStaticDemoMode()) {
    throw new Error('Download requires a local subdrop install.');
  }
  const res = await fetch(url, { headers: { 'X-Subdrop-Token': getSessionToken() } });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const a = document.createElement('a');
  const href = URL.createObjectURL(blob);
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}
