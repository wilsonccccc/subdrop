import { enforceTwoLineLayout, ensureKoreanSentencePunctuation } from './quality.mjs';

const BCP47_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/i;

export function isValidBcp47(lang) {
  const raw = String(lang || '').trim();
  return BCP47_RE.test(raw);
}

/**
 * Normalizes any BCP-47 tag (e.g. "ja", "es", "zh-Hans", "pt-BR", "ar", "he").
 * Rejects path-traversal/invalid strings cleanly by returning fallback (or '' when fallback is '').
 */
export function normalizeBcp47(lang, fallback = 'ko') {
  const raw = String(lang || '').trim().replace(/_/g, '-');
  if (!raw || !BCP47_RE.test(raw)) return fallback;
  const parts = raw.split('-');
  return parts
    .map((p, i) => {
      if (i === 0) return p.toLowerCase();
      if (p.length === 4) return p[0].toUpperCase() + p.slice(1).toLowerCase();
      if (p.length === 2 && /^[a-z]{2}$/i.test(p)) return p.toUpperCase();
      return p.toLowerCase();
    })
    .join('-');
}

export function isKoLang(lang = '') {
  return /^ko(?:[-_]|$)/i.test(String(lang || '').trim());
}

export function isEnLang(lang = '') {
  return /^en(?:[-_]|$)/i.test(String(lang || '').trim());
}

export function isRtlLang(lang = '') {
  return /^(ar|he|fa|ur|ps|dv|yi)(?:[-_]|$)/i.test(String(lang || '').trim());
}

/** Joins wrapped subtitle lines cleanly without inserting stray spaces between CJK characters (ja/zh). */
export function flattenCueLines(text = '') {
  return String(text || '')
    .replace(/([\u3000-\u30ff\u3400-\u9fff\uff00-\uffef])\s*\r?\n\s*([\u3000-\u30ff\u3400-\u9fff\uff00-\uffef])/g, '$1$2')
    .replace(/\r?\n/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Reads the translated text for `targetLang` from a cue without falling back to unrelated languages
 * (e.g. never leaks Korean text when checking Japanese/Spanish coverage).
 */
export function getCueSourceText(cue = {}) {
  return String(cue?.source ?? cue?.en ?? cue?.text ?? '').trim();
}

export function getCueTargetText(cue = {}, targetLang = '') {
  const lang = normalizeBcp47(targetLang || cue?.targetLang || 'ko', '');
  const map = cue?.translations && typeof cue.translations === 'object' ? cue.translations : null;
  if (map && lang) {
    if (typeof map[lang] === 'string' && map[lang].trim()) return map[lang].trim();
    const matchKey = Object.keys(map).find((k) => k.toLowerCase() === lang.toLowerCase());
    if (matchKey && typeof map[matchKey] === 'string' && map[matchKey].trim()) return map[matchKey].trim();
  }
  if (typeof cue?.target === 'string' && cue.target.trim()) {
    const cueLang = normalizeBcp47(cue?.targetLang || '', '');
    if (!lang || !cueLang || cueLang.toLowerCase() === lang.toLowerCase()) {
      return cue.target.trim();
    }
  }
  if (isKoLang(lang) && typeof cue?.ko === 'string' && cue.ko.trim()) {
    return cue.ko.trim();
  }
  if (isEnLang(lang) && !cue?.source && typeof cue?.en === 'string' && cue.en.trim()) {
    return cue.en.trim();
  }
  return '';
}

/**
 * Ensures every cue carries a stable zero-based integer `id` (0..N-1) and language-neutral
 * `source` / `target` fields while preserving legacy `en` / `ko` fields for backward compatibility.
 */
export function normalizeCueIds(cues = [], { targetLang } = {}) {
  const hasExplicitLang = Boolean(targetLang);
  const normLang = normalizeBcp47(targetLang || 'ko', 'ko');
  return (Array.isArray(cues) ? cues : []).map((c, idx) => {
    const source = getCueSourceText(c);
    const effectiveLang = hasExplicitLang
      ? normLang
      : normalizeBcp47(c?.targetLang || 'ko', 'ko');
    const target = getCueTargetText(c, effectiveLang);
    const translations = c?.translations && typeof c.translations === 'object' ? { ...c.translations } : {};
    if (c?.ko && !translations.ko) translations.ko = String(c.ko).trim();
    if (target && effectiveLang && !translations[effectiveLang]) translations[effectiveLang] = target;
    return {
      ...c,
      id: Number.isInteger(c?.id) && c.id >= 0 ? c.id : idx,
      start: Number(Number(c?.start || 0).toFixed(2)),
      end: Number(Number(c?.end || c?.start || 0).toFixed(2)),
      source,
      target,
      targetLang: target ? effectiveLang : (c?.targetLang || ''),
      en: String(c?.en ?? source).trim(),
      ko: String(c?.ko ?? '').trim(),
      ...(Object.keys(translations).length ? { translations } : {}),
    };
  });
}

export function computeTranslationCoverage(cues = [], targetLang = 'ko') {
  const list = Array.isArray(cues) ? cues : [];
  if (!list.length) return { total: 0, translated: 0, missingIds: [], pct: 0, targetLang: normalizeBcp47(targetLang, 'ko') };
  const lang = normalizeBcp47(targetLang, 'ko');
  const missingIds = [];
  let translated = 0;
  list.forEach((c, idx) => {
    const id = Number.isInteger(c?.id) ? c.id : idx;
    const val = getCueTargetText(c, lang);
    if (val) translated++;
    else missingIds.push(id);
  });
  return {
    total: list.length,
    translated,
    missingIds,
    pct: Math.round((translated / list.length) * 100),
    targetLang: lang,
  };
}

/**
 * Deterministically validates a translation payload submitted by the user's Claude for ANY BCP-47 language.
 * Checks: valid BCP-47 targetLang, exact cue id existence, duplicate ids, empty strings, and count coverage.
 * Korean punctuation helpers run ONLY when targetLang is Korean (`ko`).
 */
export function validateAndApplyTranslation(existingCues = [], items = [], { targetLang = 'ko', allowPartial = false } = {}) {
  const rawLang = String(targetLang || 'ko').trim();
  if (!isValidBcp47(rawLang)) {
    return { ok: false, error: `Invalid BCP-47 targetLang: ${rawLang}` };
  }
  const lang = normalizeBcp47(rawLang, 'ko');
  const isKo = isKoLang(lang);
  const cues = normalizeCueIds(existingCues, { targetLang: lang });
  const byId = new Map(cues.map((c, idx) => [c.id, idx]));
  if (!Array.isArray(items) || !items.length) {
    return { ok: false, error: 'items must be a non-empty array of { id, text }.' };
  }

  const seen = new Set();
  const unknownIds = [];
  const duplicateIds = [];
  const emptyIds = [];
  const updates = [];

  for (const item of items) {
    const id = Number(item?.id);
    if (!Number.isInteger(id) || !byId.has(id)) {
      unknownIds.push(item?.id);
      continue;
    }
    if (seen.has(id)) {
      duplicateIds.push(id);
      continue;
    }
    seen.add(id);
    const rawText = String(item?.text ?? '').trim();
    if (!rawText) {
      emptyIds.push(id);
      continue;
    }
    updates.push({ id, idx: byId.get(id), text: rawText.slice(0, 500) });
  }

  if (unknownIds.length) {
    return { ok: false, error: `Unknown cue id(s): ${unknownIds.slice(0, 10).join(', ')}`, report: { unknownIds, duplicateIds, emptyIds } };
  }
  if (duplicateIds.length) {
    return { ok: false, error: `Duplicate cue id(s): ${duplicateIds.slice(0, 10).join(', ')}`, report: { unknownIds, duplicateIds, emptyIds } };
  }
  if (emptyIds.length) {
    return { ok: false, error: `Empty translation text for cue id(s): ${emptyIds.slice(0, 10).join(', ')}`, report: { unknownIds, duplicateIds, emptyIds } };
  }

  const missingIds = cues.filter((c) => !seen.has(c.id)).map((c) => c.id);
  if (!allowPartial && missingIds.length > 0) {
    return {
      ok: false,
      error: `Alignment count mismatch: received ${updates.length}/${cues.length} cues (missing ${missingIds.length}: ${missingIds.slice(0, 10).join(', ')}). Pass allowPartial: true to save a chunk.`,
      report: { expected: cues.length, received: updates.length, missingIds },
    };
  }

  const nextCues = cues.map((c) => ({ ...c, translations: { ...(c.translations || {}) } }));
  for (const u of updates) {
    const cue = nextCues[u.idx];
    const clean = isKo
      ? enforceTwoLineLayout(ensureKoreanSentencePunctuation(u.text, cue.source || cue.en, null), 'ko')
      : enforceTwoLineLayout(u.text, lang);
    cue.translations[lang] = clean;
    cue.target = clean;
    cue.targetLang = lang;
    // Keep legacy `ko` field strictly for Korean translations — never pollute it with ja/es/ar/etc.
    if (isKo) cue.ko = clean;
    else if (isEnLang(lang) && !cue.source) cue.en = clean;
  }

  const coverage = computeTranslationCoverage(nextCues, lang);
  return {
    ok: true,
    targetLang: lang,
    cues: nextCues,
    report: {
      expected: cues.length,
      applied: updates.length,
      missingIds: coverage.missingIds,
      coveragePct: coverage.pct,
    },
  };
}

/**
 * Deterministically validates a structured summary saved by the user's Claude in ANY BCP-47 language.
 * Checks timestamps against video duration and builds outline.txt chapter lines.
 */
export function validateAndBuildSummary(input = {}, { cues = [], duration = 60, uiLang = 'ko' } = {}) {
  const maxDur = Math.max(10, Number(duration || cues.at(-1)?.end || 60));
  const clampSec = (v) => Number(Math.max(0, Math.min(maxDur, Number(v) || 0)).toFixed(2));
  const normItems = (arr, limit = 12) => (Array.isArray(arr) ? arr : [])
    .slice(0, limit)
    .map((it) => {
      const text = String(it?.text ?? '').trim().slice(0, 500);
      if (!text) return null;
      const start = clampSec(it?.start);
      const end = Math.max(start, clampSec(it?.end ?? start + 4));
      return { text, start, end };
    })
    .filter(Boolean);

  const threeLines = normItems(input.threeLines, 5);
  if (!threeLines.length) {
    return { ok: false, error: 'threeLines must contain at least one { text, start, end } entry.' };
  }
  const keyPoints = normItems(input.keyPoints, 16);
  const quotes = normItems(input.quotes, 5);
  const actionItems = normItems(input.actionItems, 10);

  const chapters = (Array.isArray(input.chapters) ? input.chapters : [])
    .slice(0, 60)
    .map((ch, idx) => {
      const title = String(ch?.title || '').trim().slice(0, 120);
      if (!title) return null;
      const start = clampSec(ch?.start);
      const end = Math.max(start, clampSec(ch?.end ?? maxDur));
      return { no: idx + 1, title, summary: String(ch?.summary || '').trim().slice(0, 300), start, end };
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start)
    .map((ch, idx) => ({ ...ch, no: idx + 1 }));

  const langKey = normalizeBcp47(uiLang || input.lang || 'ko', 'ko');
  const outlineLines = chapters.length
    ? ['[Chapters]', ...chapters.map((c) => `${c.start}|${c.title}|${c.summary}`)]
    : [];

  return {
    ok: true,
    lang: langKey,
    summary: {
      lang: langKey,
      source: 'claude-mcp',
      generatedAt: new Date().toISOString(),
      threeLines,
      keyPoints,
      chapters,
      quotes,
      actionItems,
      glossary: Array.isArray(input.glossary) ? input.glossary.slice(0, 40) : [],
    },
    outlineText: outlineLines.join('\n'),
  };
}
