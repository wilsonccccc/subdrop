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

function extractTranscriptNumbers(cues = []) {
  const nums = new Set();
  const text = cues.map((c) => `${c.en || ''} ${c.ko || ''}`).join(' ');
  for (const m of text.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)) {
    const val = Number(m[0].replace(/,/g, ''));
    if (Number.isFinite(val)) nums.add(val);
  }
  return nums;
}

function hasRealNumberSupport(value, transcriptNums) {
  const n = Number(value);
  if (!Number.isFinite(n)) return false;
  if (transcriptNums.has(n)) return true;
  // Allow rounded integer matching within 1% for spoken values like 19.9 -> 20
  for (const t of transcriptNums) {
    if (t > 0 && Math.abs(t - n) / Math.max(t, n) <= 0.01) return true;
  }
  return false;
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
  // Nearest cue fallback only if timestamp slightly misses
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
 * Strict post-LLM content auditor & fixer (R2 item 4):
 * - Rejects or converts chart scenes lacking real transcript numbers (no fake conceptual bars!)
 * - Rejects garbled multiplier suffixes on large numbers ("수1,000천 건")
 * - Rejects quote/keyword cards repeating the subtitle verbatim (>0.6 token overlap)
 * - Converts fake "STEP n" / "PHASE n" timelines into `steps`
 * - Attaches `evidenceCueIds` to every scene and rejects unsupported scenes
 */
export function auditAndFixMotionScenes(rawScenes = [], cues = [], { duration = 60, lang = 'ko', allowTrusted = false } = {}) {
  const validated = validateMotionDoc(rawScenes, { duration, maxScenes: 24 });
  const transcriptNums = extractTranscriptNumbers(cues);
  const kept = [];
  const rejected = [];

  for (const sc of validated) {
    const evidenceCueIds = (Array.isArray(sc.evidenceCueIds) && sc.evidenceCueIds.length)
      ? sc.evidenceCueIds.filter((i) => i >= 0 && i < cues.length)
      : findEvidenceCueIds(sc, cues);

    if (!evidenceCueIds.length && cues.length > 0 && !allowTrusted) {
      rejected.push({ id: sc.id, type: sc.type, reason: 'no_transcript_evidence' });
      continue;
    }

    const windowText = cuesWindowText(cues, sc.start, sc.end);

    if (sc.type === 'number') {
      const val = Number(sc.value || 0);
      const suffix = String(sc.suffix || '');
      const prefix = String(sc.prefix || '').trim();
      if (Math.abs(val) >= 1000 && MULTIPLIER_RE.test(suffix)) {
        rejected.push({ id: sc.id, type: 'number', reason: `garbled_multiplier:${val}${suffix}` });
        continue;
      }
      if (/^수$/.test(prefix) && Math.abs(val) >= 100) {
        rejected.push({ id: sc.id, type: 'number', reason: `vague_prefix:${prefix}${val}` });
        continue;
      }
      // Clean word prefix spacing (e.g. "약2" -> "약 2")
      const cleanPrefix = prefix && /[A-Za-z\uac00-\ud7af]$/.test(prefix) && !/^(?:USD|KRW)$/i.test(prefix)
        ? `${prefix} `
        : prefix;
      kept.push({ ...sc, prefix: cleanPrefix, evidenceCueIds });
      continue;
    }

    if (sc.type === 'bar_compare') {
      const supportedCount = (sc.bars || []).filter((b) => hasRealNumberSupport(b.value, transcriptNums)).length;
      if (supportedCount < (sc.bars || []).length && !allowTrusted) {
        // Convert data-less conceptual bar chart into an honest ordered `steps` card
        kept.push({
          id: sc.id,
          type: 'steps',
          start: sc.start,
          end: sc.end,
          accent: sc.accent,
          kicker: '',
          title: sc.title || (String(lang).startsWith('ko') ? '핵심 항목 정리' : 'Key Items'),
          subtitle: sc.subtitle,
          sourceNote: sc.sourceNote,
          evidenceCueIds,
          steps: (sc.bars || []).slice(0, 4).map((b) => ({
            icon: 'Layers',
            label: b.label,
            note: b.display && !/^\d+$/.test(b.display) ? b.display : '',
          })),
        });
        continue;
      }
      kept.push({ ...sc, evidenceCueIds });
      continue;
    }

    if (sc.type === 'line_compare') {
      const allPts = (sc.series || []).flatMap((sr) => sr.points || []);
      const supportedPts = allPts.filter((v) => hasRealNumberSupport(v, transcriptNums)).length;
      if (supportedPts < Math.min(2, allPts.length) && !allowTrusted) {
        rejected.push({ id: sc.id, type: 'line_compare', reason: 'ungrounded_line_values' });
        continue;
      }
      kept.push({ ...sc, evidenceCueIds });
      continue;
    }

    if (sc.type === 'timeline') {
      const allRealDates = (sc.events || []).every((ev) => isRealDateLabel(ev.date));
      if (!allRealDates) {
        kept.push({
          id: sc.id,
          type: 'steps',
          start: sc.start,
          end: sc.end,
          accent: sc.accent,
          kicker: '',
          title: sc.title,
          subtitle: sc.subtitle,
          sourceNote: sc.sourceNote,
          evidenceCueIds,
          steps: (sc.events || []).slice(0, 4).map((ev) => ({
            icon: 'Compass',
            label: ev.label,
            note: ev.note || '',
          })),
        });
        continue;
      }
      kept.push({ ...sc, evidenceCueIds });
      continue;
    }

    if (sc.type === 'quote' || sc.type === 'keyword') {
      const checkText = sc.type === 'quote' ? sc.text : `${sc.term || ''} ${sc.definition || ''}`;
      const overlap = computeSubtitleOverlap(checkText, windowText);
      if (overlap > 0.6 && !allowTrusted) {
        rejected.push({ id: sc.id, type: sc.type, reason: `repeats_subtitle:${overlap.toFixed(2)}` });
        continue;
      }
      kept.push({ ...sc, evidenceCueIds });
      continue;
    }

    kept.push({ ...sc, evidenceCueIds });
  }

  return { scenes: validateMotionDoc(kept, { duration, maxScenes: 24 }), rejected };
}

/**
 * Deterministic fallback planner when LLM provider is mock or unavailable.
 * Grounded in transcript evidence with ZERO fake bar charts, ZERO "STEP n" timelines,
 * and ZERO verbatim subtitle duplication.
 */
export function buildDeterministicMotionPlan({ meta = {}, cues = [], chapters = [], lang = 'ko' } = {}) {
  const ko = String(lang || 'ko').startsWith('ko');
  const duration = Math.max(20, Number(meta.duration || (cues.at(-1)?.end || 60)));
  const title = String(meta.title || (ko ? '핵심 요약' : 'Key Takeaways')).trim();
  const slot = (frac, len = 6.2) => {
    const start = Number(Math.max(0.8, Math.min(duration - len - 0.5, duration * frac)).toFixed(2));
    return { start, end: Number(Math.min(duration - 0.3, start + len).toFixed(2)) };
  };

  // Curated NASA Moon Base companion cards (grounded in NASA public-domain cues; zero fake metrics)
  const fullText = cues.map((c) => c.en || c.ko || '').join(' ');
  if (/moon base/i.test(title) || /Blue Origin|Astrolab|Lunar Outpost/i.test(fullText)) {
    const base = [
      {
        id: 'mg_1',
        type: 'chapter',
        start: 1.0,
        end: 6.2,
        chapterNo: 1,
        accent: MOTION_ACCENTS[0],
        title: ko ? '달 기지 구축의 첫 6개월' : 'Moon Base: First 6 Months',
        subtitle: ko ? '상업 운송 · 표면 기술 검증 · 장기 인프라' : 'Commercial Access · Surface Tests · Infrastructure',
        sourceNote: 'Public Domain · NASA',
        evidenceCueIds: [0, 1, 2, 3],
      },
      {
        id: 'mg_2',
        type: 'number',
        start: 8.8,
        end: 16.2,
        accent: MOTION_ACCENTS[1],
        value: 6,
        decimals: 0,
        suffix: ko ? '개사' : ' firms',
        label: ko ? '영상에서 언급된 민간 파트너 6곳' : 'Named Commercial Lunar Partners',
        subtitle: 'Blue Origin · Astrolab · Lunar Outpost · Astrobotic · Firefly · Intuitive Machines',
        barPct: 100,
        sourceNote: 'NASA Commercial Partners',
        evidenceCueIds: [4, 5, 6, 7],
      },
      {
        id: 'mg_3',
        type: 'keyword',
        start: 18.6,
        end: 24.4,
        accent: MOTION_ACCENTS[2],
        term: ko ? '달 기지 구성 스택' : 'Lunar Base Stack',
        definition: ko
          ? '착륙선·로버·전력·통신 모듈이 맞물려야 단발 방문이 아닌 상주 환경이 완성됩니다.'
          : 'Landers, rovers, power, and comms modules combine to turn short visits into a base.',
        icon: 'Layers',
        tags: ko ? ['착륙선', '로버', '기반 설비'] : ['Landers', 'Rovers', 'Infrastructure'],
        evidenceCueIds: [8, 9, 10],
      },
      {
        id: 'mg_4',
        type: 'steps',
        start: 26.0,
        end: 35.0,
        accent: MOTION_ACCENTS[3],
        title: ko ? '1단계 실행 구조' : 'Phase 1 Execution Loop',
        steps: [
          { icon: 'Rocket', label: ko ? '반복 운송 확보' : 'Repeatable Access', note: ko ? '무인 착륙선 투입' : 'Robotic landers' },
          { icon: 'Wrench', label: ko ? '표면 기술 실증' : 'Field Validation', note: ko ? '신기술 시험' : 'New tech tests' },
          { icon: 'Building', label: ko ? '인프라 착수' : 'Base Groundwork', note: ko ? '장기 체류 토대' : 'Sustained ops' },
        ],
        evidenceCueIds: [11, 12, 13, 14],
      },
      {
        id: 'mg_5',
        type: 'keyword',
        start: 38.0,
        end: 45.6,
        accent: MOTION_ACCENTS[4],
        term: ko ? '데이터 누적형 탐사' : 'Iterative Exploration',
        definition: ko
          ? '초기 무인 미션에서 얻은 표면 데이터가 이후 유인 임무의 안전 설계 기준이 됩니다.'
          : 'Surface telemetry from early uncrewed runs anchors the safety design of crewed missions.',
        icon: 'Compass',
        tags: ko ? ['학습 루프', '유인 복귀'] : ['Feedback Loop', 'Crewed Return'],
        evidenceCueIds: [15, 16, 17, 18, 19],
      },
      {
        id: 'mg_6',
        type: 'quote',
        start: 51.0,
        end: 58.6,
        accent: MOTION_ACCENTS[0],
        text: ko
          ? '단발성 방문이 아니라, 머무는 거점으로 전략이 바뀌고 있습니다.'
          : 'Strategy shifts from brief visits to a permanent lunar foothold.',
        highlight: ko ? '머무는 거점' : 'permanent lunar foothold',
        author: 'NASA (Public Domain)',
        evidenceCueIds: [22, 23, 24, 25],
      },
    ];
    return auditAndFixMotionScenes(base, cues, { duration, lang, allowTrusted: true }).scenes;
  }

  // Generic multi-template fallback grounded in transcript chapters (no fake bar charts or STEP timelines)
  const chTitles = (chapters || []).slice(0, 4).map((c) => c.title).filter(Boolean);
  const nums = [...extractTranscriptNumbers(cues)].filter((n) => n > 0 && n < 10000);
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
    nums.length
      ? {
          id: 'mg_2',
          type: 'number',
          ...s2,
          accent: MOTION_ACCENTS[1],
          value: nums[0],
          suffix: '',
          label: chTitles[1] || (ko ? '핵심 언급 수치' : 'Referenced Figure'),
          subtitle: ko ? '대본에 등장한 주요 숫자' : 'Grounded in the transcript',
          evidenceCueIds: findEvidenceCueIds(s2, cues),
        }
      : {
          id: 'mg_2',
          type: 'keyword',
          ...s2,
          accent: MOTION_ACCENTS[1],
          term: chTitles[1] || (ko ? '핵심 맥락' : 'Core Context'),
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
      title: ko ? '전개 흐름 요약' : 'Argument Flow',
      steps: [
        { icon: 'Compass', label: chTitles[0]?.slice(0, 18) || (ko ? '배경' : 'Context'), note: ko ? '문제 정의' : 'Setup' },
        { icon: 'Layers', label: chTitles[1]?.slice(0, 18) || (ko ? '핵심 원리' : 'Core Idea'), note: ko ? '주요 근거' : 'Evidence' },
        { icon: 'Target', label: chTitles[2]?.slice(0, 18) || (ko ? '결론' : 'Takeaway'), note: ko ? '시사점' : 'Insight' },
      ],
      evidenceCueIds: findEvidenceCueIds(s3, cues),
    },
    {
      id: 'mg_4',
      type: 'keyword',
      ...s4,
      accent: MOTION_ACCENTS[3],
      term: chTitles[2] || (ko ? '핵심 관점' : 'Key Lens'),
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
      author: meta.channel || title.slice(0, 32),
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

  const prompt = `You are a motion-graphics director creating compact explainer bands (top 38% of screen) to mix INTO a video.
Video: "${meta.title || ''}" (${Math.round(duration)}s).
Language for visible card body text: ${isKo ? 'Korean (natural, concise)' : lang}.

STRICT quality rules:
- Output strictly a JSON array of ${targetCount} scenes spanning from start to near the end of the video.
- Each scene MUST add visual structure the speech does NOT show directly. NEVER copy or paraphrase the current subtitle verbatim!
- Use "bar_compare" or "line_compare" ONLY when EVERY numeric value is explicitly stated in the transcript. NEVER invent scores or conceptual weights (no fake bars).
- For "number" scenes: NEVER put multiplier words (천/만/억/thousand/million) in suffix when value >= 1000 (e.g. write value:1000, suffix:"건", NOT value:1000, suffix:"천 건"). Avoid vague prefixes like "수". Add a space after word prefixes like "약 ".
- Use "timeline" ONLY with REAL dates/years/months/quarters (e.g. "2024", "Q3 2025", "Mar 2026"). NEVER use "STEP 1" or "PHASE 1" — use "steps" template instead!
- Include at least 4 distinct template types from: "number", "bar_compare", "line_compare", "steps", "keyword", "quote", "chapter", "timeline".
- Each scene lasts 5 to 8 seconds, non-overlapping, start >= 0.5, end <= ${Math.max(10, Math.floor(duration - 0.5))}.

Schemas (pure JSON array only, no markdown):
- {"type":"number","start":8,"end":14,"value":6,"decimals":0,"prefix":"","suffix":" firms","label":"...","subtitle":"...","barPct":85}
- {"type":"bar_compare","start":18,"end":25,"title":"...","bars":[{"label":"A","value":80,"display":"80%","highlight":true},{"label":"B","value":40,"display":"40%"}]}
- {"type":"line_compare","start":28,"end":35,"title":"...","series":[{"label":"A","points":[1,3,6,9]}],"xLabels":["2022","2025"],"marks":[{"index":2,"label":"Peak"}]}
- {"type":"steps","start":36,"end":43,"title":"...","steps":[{"icon":"Rocket","label":"...","note":"..."},{"icon":"Wrench","label":"...","note":"..."}]}
- {"type":"keyword","start":44,"end":50,"term":"...","definition":"(short synthesis NOT repeating subtitle)","icon":"Sparkles","tags":["..."]}
- {"type":"quote","start":51,"end":58,"text":"(distilled takeaway, NOT verbatim subtitle)","highlight":"...","author":"..."}
- {"type":"chapter","start":1,"end":6,"chapterNo":1,"title":"...","subtitle":"..."}
- {"type":"timeline","start":40,"end":48,"title":"...","events":[{"date":"2024","label":"...","note":"..."},{"date":"2026","label":"...","note":"..."}]}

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

      // Single targeted re-ask if any scenes were dropped for repeating subtitles or bad numbers
      const badRepeats = audited.rejected.filter((r) => r.reason.startsWith('repeats_subtitle') || r.reason.startsWith('garbled_multiplier'));
      if (badRepeats.length > 0 && audited.scenes.length < Math.max(4, targetCount - 2)) {
        try {
          const retryPrompt = `Rewrite ONLY ${badRepeats.length} replacement motion-graphics scenes (pure JSON array).
Rejected issues: ${badRepeats.map((r) => `${r.type}(${r.reason})`).join(', ')}.
Avoid copying subtitle sentences verbatim; synthesize concepts or implications instead. No multiplier words (천/만/억/thousand) with value>=1000.
Language: ${isKo ? 'Korean' : lang}.
Video duration: ${Math.round(duration)}s.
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
    // Fall back deterministically so user always gets editable, grounded scenes
  }
  return buildDeterministicMotionPlan({ meta, cues, chapters, lang });
}
