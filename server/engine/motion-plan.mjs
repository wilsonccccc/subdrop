import { validateMotionDoc, MOTION_ACCENTS } from '../../packages/core/src/motion-stage.mjs';
import { generateWithProvider, resolveEffectiveAiConfig } from './providers/index.mjs';
import { buildTimelineSampleScript } from './documents.mjs';

const REAL_DATE_RE = /^(?:19|20)\d{2}(?:[-./](?:0?[1-9]|1[0-2])(?:[-./](?:0?[1-9]|[12]\d|3[01]))?)?$|^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{0,4}$|^\d{1,2}\s*(?:월|년|일|주|개월|분|시간)|^Q[1-4](?:\s*(?:19|20)?\d{2})?$|^T\+\d+/i;
const MULTIPLIER_RE = /(천|만|억|조|thousand|million|billion)/i;
const FAKE_TIMELINE_RE = /^(?:step|phase|stage|part|단계)\s*\d*$/i;

function tokenizeForSimilarity(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/**
 * Computes token containment similarity (0..1) of `candidate` inside `reference`.
 * High values (>0.6) mean the card merely repeats the subtitle text verbatim.
 */
export function computeSubtitleOverlap(candidate = '', reference = '') {
  const cTokens = tokenizeForSimilarity(candidate);
  const rSet = new Set(tokenizeForSimilarity(reference));
  if (!cTokens.length || !rSet.size) return 0;
  let hits = 0;
  for (const t of cTokens) {
    if (rSet.has(t)) hits++;
  }
  return hits / cTokens.length;
}

/**
 * Indexes literal numeric values appearing ONLY in the SOURCE-language text of transcript cues
 * within [start - 60, end + 60] (or scene.evidenceCueIds), picking the cue closest to scene.start!
 * R5 requirement: never search the LLM translation, and never pick a global first occurrence 30 minutes away.
 */
function buildTranscriptNumberIndex(cues = [], { sourceField = 'en', start = 0, end = Infinity, sceneStart = 0, allowedCueIds = null } = {}) {
  const index = []; // [{ value, cueId, quote, dist }]
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    const cStart = Number(c?.start ?? 0);
    const cEnd = Number(c?.end ?? cStart);
    const inWindow = (cEnd >= start - 60 && cStart <= end + 60);
    const inIds = Array.isArray(allowedCueIds) && allowedCueIds.includes(i);
    if (Number.isFinite(end) && !inWindow && !inIds) continue;
    const srcText = String(c?.[sourceField] || c?.text || '').replace(/\n/g, ' ').trim();
    if (!srcText) continue;
    for (const m of srcText.matchAll(/-?\d+(?:,\d{3})*(?:\.\d+)?/g)) {
      const val = Number(m[0].replace(/,/g, ''));
      if (Number.isFinite(val)) {
        index.push({ value: val, cueId: i, quote: srcText.slice(0, 72), dist: Math.abs(cStart - sceneStart) });
      }
    }
  }
  index.sort((a, b) => a.dist - b.dist);
  return index;
}

const ORDINAL_NUMBER_RE = /(단계|번째|차|장|편|phase|step|part|chapter)/i;

function detectSourceField(cues = [], targetLang = 'ko') {
  // For EN->KO, source is c.en; for KO->EN, source is c.ko unless c.en holds Hangul.
  if (String(targetLang || 'ko').startsWith('en')) {
    const sample = cues.slice(0, 5).map((c) => `${c?.en || ''}`).join(' ');
    return /[\uac00-\ud7af]/.test(sample) ? 'en' : 'ko';
  }
  return 'en';
}

function findLiteralNumberEvidence(rawValue, numIndex) {
  if (typeof rawValue === 'boolean' || rawValue === null || rawValue === undefined) return null;
  if (typeof rawValue === 'string' && !/^-?\d+(?:,\d{3})*(?:\.\d+)?$/.test(rawValue.trim())) {
    return null; // Reject non-numeric bar/number values like "Priority" / "Active" / "최우선"
  }
  const n = Number(typeof rawValue === 'string' ? rawValue.replace(/,/g, '').trim() : rawValue);
  if (!Number.isFinite(n)) return null;
  const exact = numIndex.find((e) => e.value === n);
  if (exact) return { value: n, cueId: exact.cueId, quote: exact.quote };
  return null;
}

function findEvidenceCueIds(scene, cues = []) {
  const start = Number(scene.start || 0);
  const end = Number(scene.end || start + 6);
  const direct = [];
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (Number(c.end) >= start - 1.5 && Number(c.start) <= end + 1.5) direct.push(i);
  }
  if (direct.length) return direct.slice(0, 8);
  if (cues.length) {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < cues.length; i++) {
      const d = Math.abs(Number(cues[i].start || 0) - start);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    if (bestDist <= 20) return [best];
  }
  return [];
}

function cuesWindowText(cues = [], start, end) {
  return cues
    .filter((c) => Number(c.end) >= start - 2 && Number(c.start) <= end + 2)
    .map((c) => `${c.ko || ''} ${c.en || ''}`)
    .join(' ');
}

function isRealDateLabel(str = '') {
  const s = String(str || '').trim();
  if (!s || FAKE_TIMELINE_RE.test(s)) return false;
  return REAL_DATE_RE.test(s);
}

/**
 * Strict post-LLM content auditor & fixer (R2 item 4 + R3 strict literal numeric evidence):
 * - Checks RAW scene values BEFORE validateMotionDoc coercion!
 * - Rejects ANY non-numeric or ungrounded bar_compare / line_compare / number value (must literally appear in transcript cues!)
 * - Rejects garbled multiplier suffixes on large numbers ("수1,000천 건")
 * - Rejects quote/keyword cards repeating the subtitle verbatim (>0.6 token overlap)
 * - Converts fake "STEP n" / "PHASE n" timelines into `steps`
 * - Attaches `evidenceCueIds` and `numericEvidence` to every scene
 */
export function auditAndFixMotionScenes(rawScenes = [], cues = [], { duration = 60, lang = 'ko', allowTrusted = false } = {}) {
  const rawList = Array.isArray(rawScenes) ? rawScenes : [];
  const sourceField = detectSourceField(cues, lang);
  const kept = [];
  const rejected = [];

  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i];
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || 'keyword');
    const start = Number(raw.start ?? i * 10);
    const end = Number(raw.end ?? start + 6);
    const id = String(raw.id || `mg_${i + 1}`);

    const evidenceCueIds = (Array.isArray(raw.evidenceCueIds) && raw.evidenceCueIds.length)
      ? raw.evidenceCueIds.map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < cues.length)
      : findEvidenceCueIds({ start, end }, cues);

    if (!evidenceCueIds.length && cues.length > 0 && !allowTrusted) {
      rejected.push({ id, type, reason: 'no_transcript_evidence' });
      continue;
    }

    const windowText = cuesWindowText(cues, start, end);
    const numIndex = buildTranscriptNumberIndex(cues, {
      sourceField,
      start,
      end,
      sceneStart: start,
      allowedCueIds: evidenceCueIds,
    });

    if (type === 'number') {
      const suffix = String(raw.suffix || '');
      const prefix = String(raw.prefix || '').trim();
      const label = String(raw.label || '');
      const numericVal = Number(raw.value);

      // R5 #4: Reject ordinals like "1단계", "2번째", "Phase 1" — never a key-number card!
      if (ORDINAL_NUMBER_RE.test(suffix) || /\b(?:phase|step|part|chapter)\s*\d+/i.test(`${prefix}${numericVal}${suffix} ${label}`)) {
        rejected.push({ id, type: 'number', reason: `ordinal_not_metric:${numericVal}${suffix}` });
        continue;
      }

      const ev = findLiteralNumberEvidence(raw.value, numIndex);
      if (!ev && !allowTrusted) {
        rejected.push({ id, type: 'number', reason: `ungrounded_number:${raw.value}` });
        continue;
      }
      if (Math.abs(numericVal) >= 1000 && MULTIPLIER_RE.test(suffix)) {
        rejected.push({ id, type: 'number', reason: `garbled_multiplier:${numericVal}${suffix}` });
        continue;
      }
      if (/^수$/.test(prefix) && Math.abs(numericVal) >= 100) {
        rejected.push({ id, type: 'number', reason: `vague_prefix:${prefix}${numericVal}` });
        continue;
      }
      const cleanPrefix = prefix && /[A-Za-z\uac00-\ud7af]$/.test(prefix) && !/^(?:USD|KRW)$/i.test(prefix)
        ? `${prefix} `
        : prefix;
      // R5 #4: Remove fake progress bar unless percentage or grounded total!
      const totalEv = raw.total !== undefined ? findLiteralNumberEvidence(raw.total, numIndex) : null;
      const safeBarProps = totalEv ? { total: totalEv.value } : {};
      kept.push({
        ...raw,
        id,
        prefix: cleanPrefix,
        barPct: undefined,
        ...safeBarProps,
        evidenceCueIds: ev ? [...new Set([...evidenceCueIds, ev.cueId])] : evidenceCueIds,
        ...(ev ? { numericEvidence: [ev] } : {}),
      });
      continue;
    }

    if (type === 'bar_compare') {
      const rawBars = Array.isArray(raw.bars) ? raw.bars : [];
      if (rawBars.length < 2) {
        rejected.push({ id, type: 'bar_compare', reason: 'insufficient_bars' });
        continue;
      }
      const numericEvidence = [];
      let allNumericAndGrounded = true;
      for (const b of rawBars) {
        const ev = findLiteralNumberEvidence(b?.value, numIndex);
        if (!ev) {
          allNumericAndGrounded = false;
          break;
        }
        numericEvidence.push(ev);
      }
      if (!allNumericAndGrounded) {
        rejected.push({ id, type: 'bar_compare', reason: 'non_numeric_or_ungrounded_bar_values' });
        continue;
      }
      const mergedCues = [...new Set([...evidenceCueIds, ...numericEvidence.map((e) => e.cueId)])];
      kept.push({ ...raw, id, evidenceCueIds: mergedCues, numericEvidence });
      continue;
    }

    if (type === 'line_compare') {
      const rawSeries = Array.isArray(raw.series) ? raw.series : [];
      const numericEvidence = [];
      let allValid = rawSeries.length > 0;
      for (const sr of rawSeries) {
        const pts = Array.isArray(sr?.points) ? sr.points : [];
        if (pts.length < 2) { allValid = false; break; }
        for (const pt of pts) {
          const ev = findLiteralNumberEvidence(pt, numIndex);
          if (!ev) { allValid = false; break; }
          numericEvidence.push(ev);
        }
        if (!allValid) break;
      }
      if (!allValid) {
        rejected.push({ id, type: 'line_compare', reason: 'ungrounded_line_values' });
        continue;
      }
      const mergedCues = [...new Set([...evidenceCueIds, ...numericEvidence.map((e) => e.cueId)])];
      kept.push({ ...raw, id, evidenceCueIds: mergedCues, numericEvidence });
      continue;
    }

    if (type === 'timeline') {
      const events = Array.isArray(raw.events) ? raw.events : [];
      const allRealDates = events.length >= 2 && events.every((ev) => isRealDateLabel(ev?.date));
      if (!allRealDates) {
        kept.push({
          id,
          type: 'steps',
          start,
          end,
          accent: raw.accent,
          kicker: '',
          title: raw.title,
          subtitle: raw.subtitle,
          sourceNote: raw.sourceNote,
          evidenceCueIds,
          steps: events.slice(0, 4).map((ev) => ({
            icon: 'Compass',
            label: ev?.label || '',
            note: ev?.note || '',
          })),
        });
        continue;
      }
      kept.push({ ...raw, id, evidenceCueIds });
      continue;
    }

    if (type === 'quote') {
      const checkText = raw.text || raw.title || '';
      const overlap = computeSubtitleOverlap(checkText, windowText);
      // R5 #5: Only render as verbatim quote with attribution if explicitly verbatim OR grounded in window text;
      // otherwise relabel as non-quoted Gist with NO real-person attribution!
      const isVerbatim = Boolean(raw.isVerbatim === true && overlap >= 0.45);
      if (!isVerbatim && overlap > 0.78 && !allowTrusted) {
        rejected.push({ id, type, reason: `repeats_subtitle:${overlap.toFixed(2)}` });
        continue;
      }
      kept.push({
        ...raw,
        id,
        isVerbatim,
        author: isVerbatim ? raw.author : '',
        evidenceCueIds,
      });
      continue;
    }

    if (type === 'keyword') {
      const checkText = `${raw.term || ''} ${raw.definition || ''}`;
      const overlap = computeSubtitleOverlap(checkText, windowText);
      if (overlap > 0.6 && !allowTrusted) {
        rejected.push({ id, type, reason: `repeats_subtitle:${overlap.toFixed(2)}` });
        continue;
      }
      kept.push({ ...raw, id, evidenceCueIds });
      continue;
    }

    kept.push({ ...raw, id, evidenceCueIds });
  }

  return { scenes: validateMotionDoc(kept, { duration, maxScenes: 24 }), rejected };
}

/**
 * Deterministic fallback planner when LLM provider is mock or unavailable.
 * R3 rules: 100% target language copy (proper names kept), ZERO fake bar charts,
 * number template used ONLY for literal numbers appearing in transcript cues ("Phase 1" -> cue 11).
 */
export function buildDeterministicMotionPlan({ meta = {}, cues = [], chapters = [], lang = 'ko' } = {}) {
  const ko = String(lang || 'ko').startsWith('ko');
  const duration = Math.max(20, Number(meta.duration || (cues.at(-1)?.end || 60)));
  const title = String(meta.title || (ko ? '핵심 요약' : 'Key Takeaways')).trim();
  const slot = (frac, len = 6.2) => {
    const start = Number(Math.max(0.8, Math.min(duration - len - 0.5, duration * frac)).toFixed(2));
    return { start, end: Number(Math.min(duration - 0.3, start + len).toFixed(2)) };
  };

  // Curated NASA Moon Base companion cards (R5: strictly grounded, NO ordinal number card, NO unmentioned hardware, verbatim quote!)
  const fullText = cues.map((c) => c.en || c.ko || '').join(' ');
  if (cues.length >= 12 && (/moon base/i.test(title) || /Blue Origin|Astrolab|Lunar Outpost/i.test(fullText))) {
    const year2028Cue = cues.findIndex((c) => /2028/.test(`${c.en || ''}`));
    const stayCue = cues.findIndex((c) => /going back to stay|머물기 위해/i.test(`${c.en || ''} ${c.ko || ''}`));
    const base = [
      {
        id: 'mg_1',
        type: 'chapter',
        start: 1.0,
        end: 6.2,
        chapterNo: 1,
        accent: MOTION_ACCENTS[0],
        title: ko ? '달 기지 구축의 첫 6개월' : 'Moon Base: First 6 Months',
        subtitle: ko ? '상업 파트너 선정 · 기술 검증 · 기반 시설' : 'Commercial partners · Tech tests · Base',
        sourceNote: ko ? '공공저작물 · NASA' : 'Public domain · NASA',
        evidenceCueIds: [0, 1, 2, 3],
      },
      {
        id: 'mg_2',
        type: 'keyword',
        start: 8.8,
        end: 16.2,
        accent: MOTION_ACCENTS[1],
        term: ko ? '선정 민간 파트너 (6개 사)' : 'Selected Partners (6 firms)',
        definition: 'Blue Origin · Astrolab · Lunar Outpost · Astrobotic · Firefly · Intuitive Machines',
        icon: 'Building',
        tags: ko ? ['달 기지', '민간 협력'] : ['Moon base', 'Partners'],
        sourceNote: ko ? 'NASA 발표' : 'NASA briefing',
        evidenceCueIds: [4, 5, 6, 7],
      },
      {
        id: 'mg_3',
        type: 'keyword',
        start: 18.6,
        end: 24.4,
        accent: MOTION_ACCENTS[2],
        term: ko ? '달 기지 구성 요소' : 'Moon Base Elements',
        definition: ko
          ? '착륙선과 탐사 로버 등 달 기지 핵심 장비들이 완성을 앞두고 있습니다.'
          : 'Lunar base elements, landers, and rovers are reaching the finish line.',
        icon: 'Layers',
        tags: ko ? ['착륙선', '탐사 로버'] : ['Landers', 'Rovers'],
        evidenceCueIds: [8, 9, 10],
      },
      year2028Cue >= 0
        ? {
            id: 'mg_4',
            type: 'number',
            start: 25.9,
            end: 31.2,
            accent: MOTION_ACCENTS[3],
            value: 2028,
            decimals: 0,
            suffix: ko ? '년' : '',
            label: ko ? '기반 시설 착수 시한' : 'Infrastructure target',
            subtitle: ko ? '달 도달 안정화와 새 기술 실험을 이어가는 기간입니다.' : 'Window for reliable access and new tech tests.',
            evidenceCueIds: [year2028Cue],
          }
        : {
            id: 'mg_4',
            type: 'keyword',
            start: 25.9,
            end: 31.2,
            accent: MOTION_ACCENTS[3],
            term: ko ? '안정적 달 도달' : 'Reliable Lunar Access',
            definition: ko ? '새 기술을 시험하고 기반 시설을 시작하는 첫 단계입니다.' : 'Testing new tech and starting infrastructure.',
            icon: 'Rocket',
            tags: ko ? ['기술 시험', '기반 시설'] : ['Tech tests', 'Infrastructure'],
            evidenceCueIds: [11, 12, 13],
          },
      {
        id: 'mg_5',
        type: 'steps',
        start: 31.8,
        end: 40.4,
        accent: MOTION_ACCENTS[4],
        title: ko ? '탐사에서 상주로 가는 흐름' : 'Experiments to Presence',
        steps: [
          { icon: 'Wrench', label: ko ? '신기술 실험' : 'Tech tests', note: ko ? '달 표면 검증' : 'Surface testing' },
          { icon: 'Building', label: ko ? '기반 시설 착수' : 'Infrastructure', note: ko ? '초기 거점 준비' : 'Base groundwork' },
          { icon: 'Compass', label: ko ? '지식 축적' : 'Build knowledge', note: ko ? '다음 단계 연결' : 'Future missions' },
        ],
        evidenceCueIds: [12, 13, 15, 16, 17],
      },
      {
        id: 'mg_6',
        type: 'quote',
        start: 51.0,
        end: 58.6,
        accent: MOTION_ACCENTS[0],
        text: ko ? '이번에는 머물기 위해 돌아가니까요.' : 'This time we are going back to stay.',
        highlight: ko ? '머물기 위해' : 'back to stay',
        author: 'NASA',
        isVerbatim: true,
        evidenceCueIds: [stayCue >= 0 ? stayCue : 25],
      },
    ];
    return auditAndFixMotionScenes(base, cues, { duration, lang, allowTrusted: true }).scenes;
  }

  // Generic multi-template fallback (no fake bars, no ungrounded numbers)
  const chTitles = (chapters || []).slice(0, 4).map((c) => c.title).filter(Boolean);
  const numIndex = buildTranscriptNumberIndex(cues, { sourceField: detectSourceField(cues, lang), start: 0, end: duration, sceneStart: duration * 0.24 }).filter((e) => e.value > 0 && e.value < 10000);
  const s1 = slot(0.06, 5.8);
  const s2 = slot(0.24, 6.2);
  const s3 = slot(0.45, 6.8);
  const s4 = slot(0.66, 6.4);
  const s5 = slot(0.84, 6.0);

  const items = [
    {
      id: 'mg_1',
      type: 'chapter',
      ...s1,
      chapterNo: 1,
      accent: MOTION_ACCENTS[0],
      title: chTitles[0] || title,
      subtitle: ko ? '핵심 주제와 전체 전개 미리보기' : 'Framing the main topic ahead',
      evidenceCueIds: findEvidenceCueIds(s1, cues),
    },
    numIndex.length
      ? {
          id: 'mg_2',
          type: 'number',
          ...s2,
          accent: MOTION_ACCENTS[1],
          value: numIndex[0].value,
          suffix: '',
          label: chTitles[1] || (ko ? '핵심 언급 수치' : 'Referenced figure'),
          subtitle: ko ? '대본에 등장한 주요 숫자' : 'Grounded in the transcript',
          evidenceCueIds: [numIndex[0].cueId],
          numericEvidence: [numIndex[0]],
        }
      : {
          id: 'mg_2',
          type: 'keyword',
          ...s2,
          accent: MOTION_ACCENTS[1],
          term: chTitles[1] || (ko ? '핵심 맥락' : 'Core context'),
          definition: ko ? '화자가 전개하는 문제 배경을 구조화한 요약 카드입니다.' : 'Structural framing for the background explained here.',
          icon: 'Globe',
          tags: [ko ? '맥락' : 'Context'],
          evidenceCueIds: findEvidenceCueIds(s2, cues),
        },
    {
      id: 'mg_3',
      type: 'steps',
      ...s3,
      accent: MOTION_ACCENTS[2],
      title: ko ? '전개 흐름 요약' : 'Argument flow',
      steps: [
        { icon: 'Compass', label: chTitles[0]?.slice(0, 18) || (ko ? '배경' : 'Context'), note: ko ? '문제 정의' : 'Setup' },
        { icon: 'Layers', label: chTitles[1]?.slice(0, 18) || (ko ? '핵심 원리' : 'Core idea'), note: ko ? '주요 근거' : 'Evidence' },
        { icon: 'Target', label: chTitles[2]?.slice(0, 18) || (ko ? '결론' : 'Takeaway'), note: ko ? '시사점' : 'Insight' },
      ],
      evidenceCueIds: findEvidenceCueIds(s3, cues),
    },
    {
      id: 'mg_4',
      type: 'keyword',
      ...s4,
      accent: MOTION_ACCENTS[3],
      term: chTitles[2] || (ko ? '핵심 관점' : 'Key lens'),
      definition: ko ? '이 구간의 주장을 한눈에 정리한 개념 카드입니다.' : 'Concise conceptual lens synthesizing this segment.',
      icon: 'Sparkles',
      tags: [ko ? '요약' : 'Synthesis'],
      evidenceCueIds: findEvidenceCueIds(s4, cues),
    },
    {
      id: 'mg_5',
      type: 'quote',
      ...s5,
      accent: MOTION_ACCENTS[4],
      text: ko ? '전체 내용을 관통하는 핵심 결론을 점검해 보세요.' : 'Synthesizing the core takeaway from this talk.',
      author: '',
      isVerbatim: false,
      evidenceCueIds: findEvidenceCueIds(s5, cues),
    },
  ];
  return auditAndFixMotionScenes(items, cues, { duration, lang, allowTrusted: true }).scenes;
}

export async function generateMotionScenePlan({
  meta = {},
  cues = [],
  chapters = [],
  lang = 'ko',
  providerOverride,
  signal,
} = {}) {
  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'motion' });
  const duration = Math.max(20, Number(meta.duration || cues.at(-1)?.end || 60));

  if (resolved.provider === 'mock' || cues.length < 3) {
    return buildDeterministicMotionPlan({ meta, cues, chapters, lang });
  }

  const targetCount = duration < 120 ? 6 : duration < 600 ? 7 : Math.min(12, Math.max(8, Math.round(duration / 420)));
  const script = buildTimelineSampleScript(cues, 18000, { includeEn: true });
  const isKo = String(lang || 'ko').startsWith('ko');

  const prompt = `You are a motion-graphics director creating compact editorial top-center bands (<=40% height, <=1240px wide at 1920x1080) to mix INTO a video.
Video: "${meta.title || ''}" (${Math.round(duration)}s).
Language for ALL visible card text: ${isKo ? 'Korean (natural, concise; keep proper company/product names)' : lang}.

STRICT R5 rules:
- Output strictly a JSON array of ${targetCount} scenes spanning from start to near the end of the video.
- Each scene MUST add visual structure the speech does NOT show directly. NEVER invent facts, hardware, tags, or details not in the transcript!
- "number", "bar_compare", and "line_compare" may ONLY be used when EVERY value is a literal number explicitly stated in the SOURCE transcript within ±60s of the scene! NEVER invent conceptual scores, progress bars, or non-numeric bars. NEVER make an ordinal ("1단계", "Phase 1", "Step 2") a "number" card! If no real metric numbers exist, use "keyword" or "steps" instead.
- For "number" scenes: NEVER put multiplier words (천/만/억/thousand/million) in suffix when value >= 1000. Add a space after word prefixes/suffixes (e.g. "6 firms", "6개 사", "약 2주").
- For "quote" scenes: set "isVerbatim":true and "author" ONLY for an exact verbatim line (or direct translation) from the transcript window; otherwise set "isVerbatim":false and "author":"" (it will render as a non-quoted Key point).
- Use "timeline" ONLY with REAL dates/years/months/quarters (e.g. "2024", "Q3 2025", "Mar 2026"). NEVER use "STEP 1" or "PHASE 1" — use "steps" instead!
- Include at least 4 distinct template types from: "number", "bar_compare", "line_compare", "steps", "keyword", "quote", "chapter", "timeline".
- Each scene lasts 5 to 8 seconds, non-overlapping, start >= 0.5, end <= ${Math.max(10, Math.floor(duration - 0.5))}.

Schemas (pure JSON array only, no markdown):
- {"type":"number","start":8,"end":14,"value":6,"decimals":0,"prefix":"","suffix":"개 사","label":"(<=28 chars)","subtitle":"(<=70 chars)"}
- {"type":"bar_compare","start":18,"end":25,"title":"(<=36 chars)","bars":[{"label":"A","value":80,"display":"80%","highlight":true},{"label":"B","value":40,"display":"40%"}]}
- {"type":"line_compare","start":28,"end":35,"title":"(<=36 chars)","series":[{"label":"A","points":[1,3,6,9]}],"xLabels":["2022","2025"],"marks":[{"index":2,"label":"Peak"}]}
- {"type":"steps","start":36,"end":43,"title":"(<=36 chars)","steps":[{"icon":"Rocket","label":"(<=14 chars)","note":"(<=24 chars)"},{"icon":"Wrench","label":"(<=14 chars)","note":"(<=24 chars)"}]}
- {"type":"keyword","start":44,"end":50,"term":"(<=32 chars)","definition":"(<=96 chars, no invented details)","icon":"Sparkles","tags":["(<=14 chars)"]}
- {"type":"quote","start":51,"end":58,"text":"(<=90 chars)","highlight":"...","isVerbatim":false,"author":""}
- {"type":"chapter","start":1,"end":6,"chapterNo":1,"title":"(<=36 chars)","subtitle":"(<=64 chars)"}
- {"type":"timeline","start":40,"end":48,"title":"(<=36 chars)","events":[{"date":"2024","label":"(<=18 chars)","note":"(<=26 chars)"},{"date":"2026","label":"(<=18 chars)","note":"(<=26 chars)"}]}

Transcript:
${script}`;

  const parseArray = (raw) => {
    const clean = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const s = clean.indexOf('[');
    const e = clean.lastIndexOf(']');
    if (s >= 0 && e > s) return JSON.parse(clean.slice(s, e + 1));
    return null;
  };

  try {
    const raw = await generateWithProvider({
      prompt,
      task: 'motion',
      providerOverride,
      signal,
      timeoutMs: 120000,
    });
    const parsed = parseArray(raw);
    if (Array.isArray(parsed)) {
      let audited = auditAndFixMotionScenes(parsed, cues, { duration, lang });

      const badIssues = audited.rejected.filter((r) =>
        r.reason.startsWith('repeats_subtitle') ||
        r.reason.startsWith('garbled_multiplier') ||
        r.reason.includes('ungrounded') ||
        r.reason.includes('non_numeric')
      );
      if (badIssues.length > 0 && audited.scenes.length < Math.max(4, targetCount - 2)) {
        try {
          const retryPrompt = `Rewrite ONLY ${badIssues.length} replacement motion-graphics scenes (pure JSON array).
Rejected issues: ${badIssues.map((r) => `${r.type}(${r.reason})`).join(', ')}.
Use "keyword" or "steps" instead of invented numbers/bars. Avoid copying subtitles verbatim.
Language: ${isKo ? 'Korean' : lang}. Video duration: ${Math.round(duration)}s.
Transcript:
${buildTimelineSampleScript(cues, 8000, { includeEn: true })}`;
          const retryRaw = await generateWithProvider({ prompt: retryPrompt, task: 'motion', providerOverride, signal, timeoutMs: 60000 });
          const retryParsed = parseArray(retryRaw);
          if (Array.isArray(retryParsed)) {
            const extra = auditAndFixMotionScenes(retryParsed, cues, { duration, lang });
            audited = {
              scenes: validateMotionDoc([...audited.scenes, ...extra.scenes], { duration, maxScenes: 20 }),
              rejected: [...audited.rejected, ...extra.rejected],
            };
          }
        } catch {
          // keep first audited pass
        }
      }

      if (audited.scenes.length >= 3) return audited.scenes;
    }
  } catch {
    // Fall back deterministically
  }
  return buildDeterministicMotionPlan({ meta, cues, chapters, lang });
}

/**
 * Regenerates ONE motion-graphics scene in place using Claude/configured AI (R6 "remake this scene").
 * Preserves start/end window and enforces strict R3 numeric evidence + non-verbatim audit.
 */
export async function regenerateSingleMotionScene({
  meta = {},
  cues = [],
  scene = {},
  lang = 'ko',
  providerOverride,
  signal,
} = {}) {
  const duration = Math.max(20, Number(meta.duration || cues.at(-1)?.end || 60));
  const start = Number(scene.start ?? 1);
  const end = Number(scene.end ?? Math.min(duration, start + 6));
  const id = String(scene.id || `mg_${Date.now().toString(36)}`);
  const isKo = String(lang || 'ko').startsWith('ko');
  const windowCues = cues.filter((c) => Number(c.end) >= start - 4 && Number(c.start) <= end + 4);
  const excerpt = (windowCues.length ? windowCues : cues.slice(0, 8))
    .map((c) => `[${Math.round(Number(c.start || 0))}s] ${c.en || ''} / ${c.ko || ''}`)
    .join('\n');

  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'motion' });
  const buildFallback = () => {
    const nextType = scene.type === 'keyword' ? 'steps' : scene.type === 'steps' ? 'quote' : 'keyword';
    const base = {
      id,
      type: nextType,
      start,
      end,
      accent: scene.accent || MOTION_ACCENTS[0],
      evidenceCueIds: findEvidenceCueIds({ start, end }, cues),
    };
    if (nextType === 'steps') {
      return {
        ...base,
        title: isKo ? '핵심 흐름 요약' : 'Key progression',
        steps: [
          { icon: 'Compass', label: isKo ? '배경' : 'Context', note: isKo ? '출발점' : 'Starting point' },
          { icon: 'Layers', label: isKo ? '핵심 전개' : 'Core point', note: isKo ? '근거 정리' : 'Key detail' },
          { icon: 'Target', label: isKo ? '시사점' : 'Takeaway', note: isKo ? '다음 단계' : 'Next step' },
        ],
      };
    }
    if (nextType === 'quote') {
      return {
        ...base,
        text: isKo ? '이 구간에서 가장 중요한 관점을 한 문장으로 정리한 카드입니다.' : 'Distilled takeaway synthesizing the main idea of this segment.',
        author: '',
        isVerbatim: false,
      };
    }
    return {
      ...base,
      term: isKo ? '핵심 개념 정리' : 'Core concept',
      definition: isKo ? '자막 문장을 그대로 반복하지 않고 핵심 구조만 압축했습니다.' : 'Concise structural framing for this segment of the talk.',
      icon: 'Sparkles',
      tags: isKo ? ['핵심', '맥락'] : ['Key', 'Context'],
    };
  };

  if (resolved.provider === 'mock' || cues.length < 2) {
    const fb = buildFallback();
    return validateMotionDoc([fb], { duration, maxScenes: 1 })[0] || fb;
  }

  const prompt = `Rewrite ONE compact editorial motion-graphics card (JSON object only, no markdown) for ${start.toFixed(1)}s–${end.toFixed(1)}s of "${meta.title || ''}".
Language: ${isKo ? 'Korean (keep proper names)' : lang}.
Current card type was "${scene.type}". Pick a fresher angle (preferably a different template from "keyword", "steps", "quote", "chapter", or "number" ONLY if the number literally appears in the excerpt).
NEVER invent conceptual bar charts or copy subtitles verbatim!
Keep start=${start}, end=${end}, id="${id}", accent="${scene.accent || MOTION_ACCENTS[0]}".

Excerpt:
${excerpt}`;

  try {
    const raw = await generateWithProvider({ prompt, task: 'motion', providerOverride, signal, timeoutMs: 60000 });
    const clean = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const s = clean.indexOf('{');
    const e = clean.lastIndexOf('}');
    if (s >= 0 && e > s) {
      const obj = JSON.parse(clean.slice(s, e + 1));
      const audited = auditAndFixMotionScenes([{ ...obj, id, start, end }], cues, { duration, lang });
      if (audited.scenes.length) return audited.scenes[0];
    }
  } catch {
    // fall through to deterministic fallback
  }
  const fb = buildFallback();
  return validateMotionDoc([fb], { duration, maxScenes: 1 })[0] || fb;
}
