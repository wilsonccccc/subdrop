import { enforceTwoLineLayout, ensureKoreanSentencePunctuation } from './quality.mjs';

/**
 * Ensures every cue carries a stable zero-based integer `id` (0..N-1) so external
 * callers (such as the user's Claude over MCP) can save translations deterministically.
 */
export function normalizeCueIds(cues = []) {
  return (Array.isArray(cues) ? cues : []).map((c, idx) => ({
    ...c,
    id: Number.isInteger(c?.id) && c.id >= 0 ? c.id : idx,
    start: Number(Number(c?.start || 0).toFixed(2)),
    end: Number(Number(c?.end || c?.start || 0).toFixed(2)),
    en: String(c?.en ?? c?.text ?? '').trim(),
    ko: String(c?.ko ?? '').trim(),
  }));
}

export function computeTranslationCoverage(cues = [], targetLang = 'ko') {
  const list = Array.isArray(cues) ? cues : [];
  if (!list.length) return { total: 0, translated: 0, missingIds: [], pct: 0 };
  const field = String(targetLang || 'ko').toLowerCase().startsWith('en') ? 'en' : 'ko';
  const missingIds = [];
  let translated = 0;
  list.forEach((c, idx) => {
    const id = Number.isInteger(c?.id) ? c.id : idx;
    if (String(c?.[field] || '').trim()) translated++;
    else missingIds.push(id);
  });
  return {
    total: list.length,
    translated,
    missingIds,
    pct: Math.round((translated / list.length) * 100),
  };
}

/**
 * Deterministically validates a translation payload submitted by the user's Claude.
 * Checks: exact cue id existence, duplicate ids, empty strings, and count coverage.
 * Returns { ok, error?, cues?, report }.
 */
export function validateAndApplyTranslation(existingCues = [], items = [], { targetLang = 'ko', allowPartial = false } = {}) {
  const cues = normalizeCueIds(existingCues);
  const byId = new Map(cues.map((c, idx) => [c.id, idx]));
  if (!Array.isArray(items) || !items.length) {
    return { ok: false, error: 'items must be a non-empty array of { id, text }.' };
  }

  const isTargetEn = String(targetLang || 'ko').toLowerCase().startsWith('en');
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

  const nextCues = cues.map((c) => ({ ...c }));
  for (const u of updates) {
    const cue = nextCues[u.idx];
    const clean = isTargetEn
      ? enforceTwoLineLayout(u.text, 'en')
      : enforceTwoLineLayout(ensureKoreanSentencePunctuation(u.text, cue.en, null), 'ko');
    if (isTargetEn) cue.en = clean;
    else cue.ko = clean;
  }

  const coverage = computeTranslationCoverage(nextCues, targetLang);
  return {
    ok: true,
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
 * Deterministically validates a structured summary saved by the user's Claude.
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

  const langKey = String(uiLang || 'ko').toLowerCase().startsWith('en') ? 'en' : 'ko';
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
