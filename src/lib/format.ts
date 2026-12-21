export function formatDuration(sec = 0): string {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function extractYoutubeIdClient(url = ''): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

export function isLikelyValidUrl(raw = ''): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export { TARGET_LANG_OPTIONS } from '../i18n/langOptions';

export function isRtlLangCode(code = ''): boolean {
  return /^(ar|he|fa|ur|ps|dv|yi)(?:[-_]|$)/i.test(String(code || '').trim());
}

function flattenCueLinesClient(text = ''): string {
  return String(text || '')
    .replace(/([\u3000-\u30ff\u3400-\u9fff\uff00-\uffef])\s*\r?\n\s*([\u3000-\u30ff\u3400-\u9fff\uff00-\uffef])/g, '$1$2')
    .replace(/\r?\n/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function getCueDisplayTarget(
  cue: { target?: string; ko?: string; targetLang?: string; translations?: Record<string, string> } | null | undefined,
  targetLang = '',
): string {
  if (!cue) return '';
  const lang = String(targetLang || cue.targetLang || '').trim().toLowerCase();
  if (cue.translations && lang) {
    const key = Object.keys(cue.translations).find((k) => k.toLowerCase() === lang);
    if (key && cue.translations[key]?.trim()) return flattenCueLinesClient(cue.translations[key]);
  }
  if (cue.target?.trim()) return flattenCueLinesClient(cue.target);
  if ((!lang || lang.startsWith('ko')) && cue.ko?.trim()) return flattenCueLinesClient(cue.ko);
  return '';
}

export function getCueDisplaySource(
  cue: { source?: string; en?: string } | null | undefined,
): string {
  if (!cue) return '';
  return flattenCueLinesClient(String(cue.source || cue.en || ''));
}
