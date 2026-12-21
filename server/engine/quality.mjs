import { SUPPORTED_TARGET_LANGS } from '../config.mjs';

export const LANG_META = {
  auto: { code: 'auto', nameEn: 'Auto Detect', nameKo: '자동 감지', maxCharsPerLine: 40, minDur: 1.2, maxDur: 6.5 },
  ...Object.fromEntries(SUPPORTED_TARGET_LANGS.map((l) => [l.code, l])),
  zh: SUPPORTED_TARGET_LANGS.find((l) => l.code === 'zh-Hans'),
};

export function getLangInfo(code = 'ko') {
  const raw = String(code || 'ko').trim().toLowerCase();
  if (!raw || raw === 'ko' || raw.startsWith('ko-')) return LANG_META.ko;
  if (raw === 'zh' || raw === 'zh-cn' || raw === 'zh-hans' || raw.startsWith('zh-')) {
    return LANG_META['zh-Hans'];
  }
  const base = raw.split(/[-_]/)[0];
  if (LANG_META[raw]) return LANG_META[raw];
  if (LANG_META[base]) return LANG_META[base];
  // Neutral fallback for any BCP-47 language (e.g., ar, he, th, uk, pl, it, tr, ru, hi)
  const isCjk = /^(ja|zh|yue)(?:[-_]|$)/.test(raw);
  return {
    code: raw,
    nameEn: raw,
    nameKo: raw,
    native: raw,
    maxCharsPerLine: isCjk ? 20 : 42,
    minDur: 1.2,
    maxDur: 6.5,
  };
}

export function formatDurationHms(sec = 0) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function parseGlossaryPairs(customGlossary = '') {
  const pairs = [];
  for (const line of String(customGlossary || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([^→\->:\n]+?)\s*(?:→|->|:)\s*(.+?)\s*$/);
    if (m) {
      const src = m[1].trim();
      const dst = m[2].trim();
      if (src && dst && !src.startsWith('[')) pairs.push([src, dst]);
    }
  }
  return pairs;
}

export function enforceTwoLineLayout(text, targetLang = 'ko') {
  const info = getLangInfo(targetLang);
  const maxLine = info.maxCharsPerLine || 18;
  const normalized = String(text || '')
    .replace(/\\n/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!normalized.length) return '';
  const flat = normalized.join(' ').replace(/\s+/g, ' ').trim();
  if (normalized.length <= 2 && normalized.every((l) => l.length <= maxLine)) {
    return normalized.join('\n');
  }
  if (flat.length <= maxLine) return flat;

  const mid = Math.floor(flat.length / 2);
  let bestIdx = -1;
  let bestScore = Infinity;
  for (let i = 2; i < flat.length - 2; i++) {
    if (flat[i] === ' ') {
      const leftLen = i;
      const rightLen = flat.length - i - 1;
      const overflowPenalty = Math.max(0, leftLen - maxLine) * 8 + Math.max(0, rightLen - maxLine) * 8;
      const punctBonus = /[,.;:!?·]$/.test(flat.slice(0, i)) ? -6 : 0;
      const score = Math.abs(i - mid) + overflowPenalty + punctBonus;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }
  if (bestIdx > 0) return `${flat.slice(0, bestIdx).trim()}\n${flat.slice(bestIdx + 1).trim()}`;
  return `${flat.slice(0, maxLine).trim()}\n${flat.slice(maxLine).trim()}`;
}

export function enforceGlossaryOnCue(targetText, sourceText, pairs) {
  let out = String(targetText || '');
  const violations = [];
  const srcLower = String(sourceText || '').toLowerCase();
  for (const [src, dst] of pairs) {
    if (!src || !dst) continue;
    if (srcLower.includes(src.toLowerCase())) {
      const escSrc = src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (src.toLowerCase() !== dst.toLowerCase() && new RegExp(escSrc, 'i').test(out) && !out.includes(dst)) {
        out = out.replace(new RegExp(escSrc, 'gi'), dst);
      }
      if (!out.toLowerCase().includes(dst.toLowerCase())) {
        violations.push({ expected: dst, sourceTerm: src });
      }
    }
  }
  return { text: out, violations };
}

const KO_TRANSLATIONESE_PATTERNS = [
  { name: 'direct_noun_phrase_에_대한', re: /에\s*대한\s/ },
  { name: 'direct_means_를_통해', re: /(을|를)\s*통해\s/ },
  { name: 'nominalized_것이다', re: /하는\s*것(이다|입니다)/ },
  { name: 'pronoun_그것은', re: /(^|\s)(그것은|그들은|이것은|당신은)\s/ },
  { name: 'literal_수_있습니다', re: /할\s*수\s*있습니다/ },
];

export function detectTranslationese(text, targetLang = 'ko') {
  const txt = String(text || '').replace(/\n/g, ' ').trim();
  if (!txt) return [];
  if (targetLang === 'ko') {
    return KO_TRANSLATIONESE_PATTERNS.filter((p) => p.re.test(txt)).map((p) => p.name);
  }
  if (targetLang === 'en') {
    const hits = [];
    if (/\s{2,}/.test(txt)) hits.push('double_spaces');
    if (/[\uac00-\ud7af]/.test(txt)) hits.push('untranslated_hangul');
    return hits;
  }
  return [];
}

export function deterministicRewriteTranslationese(text, targetLang = 'ko') {
  if (targetLang !== 'ko') return String(text || '').replace(/\s{2,}/g, ' ').trim();
  return String(text || '')
    .replace(/^(그것은|이것은)\s+/gm, '')
    .replace(/(^|\s)(당신은|그들은)\s+/g, '$1')
    .replace(/에\s*대한\s*/g, ' 관련 ')
    .replace(/(을|를)\s*통해\s*/g, '$1 써서 ')
    .replace(/하는\s*것입니다\.?/g, '하는 거예요.')
    .replace(/할\s*수\s*있습니다\.?/g, '가능해요.')
    .replace(/ {2,}/g, ' ')
    .trim();
}

const KO_COMPLETE_ENDING_RE =
  /(?:니다|습니까|ㅂ니까|까요|나요|가요|에요|예요|이에요|어요|아요|해요|돼요|봐요|줘요|와요|셔요|여요|세요|군요|네요|죠|거예요|겁니다|걸요|텐데요|거든요|잖아요|더라고요|있다|없다|한다|된다|갔다|왔다|다)$/;
const KO_QUESTION_ENDING_RE = /(?:까요|나요|가요|습니까|ㅂ니까|은가요|인가요|는지요)$/;

export function ensureKoreanSentencePunctuation(koText = '', enText = '', nextCue = null) {
  const s = String(koText || '').trimEnd();
  if (!s || /[.?!…,:;"'”’)\]]$/.test(s)) return s;
  const enTrim = String(enText || '').trim();
  const enEnded = /[.!?]["'”’)\]]*$/.test(enTrim);
  const enQuestion = /\?["'”’)\]]*$/.test(enTrim);
  const nextContinues = nextCue && /^[a-z]/.test(String(nextCue.en || '').trim());
  if ((enEnded || !nextContinues) && KO_COMPLETE_ENDING_RE.test(s)) {
    return `${s}${enQuestion || KO_QUESTION_ENDING_RE.test(s) ? '?' : '.'}`;
  }
  return s;
}

const DANGLING_SPLIT_EN = new Set([
  'a', 'an', 'the',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'into', 'onto', 'upon', 'per', 'via',
  'about', 'against', 'between', 'through', 'during', 'without', 'under', 'over', 'above', 'below', 'across', 'after', 'before',
  'and', 'or', 'but', 'nor', 'yet', 'so', 'that', 'which', 'who', 'whom', 'whose', 'where', 'when', 'while', 'if',
  'although', 'though', 'because', 'since', 'until', 'unless', 'than',
  'my', 'our', 'your', 'their', 'his', 'her', 'its', 'this', 'these', 'those', 'every', 'each', 'both', 'some', 'any', 'no',
  'i', 'we', 'you', 'they', 'he', 'she',
  'want', 'need', 'going', 'try', 'start', 'begin', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must',
  'have', 'has', 'had', 'am', 'is', 'are', 'was', 'were', 'be', 'being', 'not', 'very', 'too', 'just', 'actually', 'also',
]);

const DANGLING_SPLIT_KO = new Set([
  '그', '이', '저', '새', '헌', '약', '총', '매', '각', '모든', '어떤', '한', '두', '세',
  '및', '또는', '혹은', '그리고', '하지만', '그러나', '그래서', '그런데', '따라서',
  '은', '는', '이', '가', '을', '를', '의', '에', '에서', '로', '으로', '와', '과', '도', '만', '까지', '부터',
]);

export function isDanglingSplitWord(word, _lang = 'auto') {
  const raw = String(word || '').trim();
  if (!raw || /[.?!。？！,;]$/.test(raw)) return false;
  const cleaned = raw.replace(/^[\s"'`(\[{«<]+|[\s"'`)\]}»>:,;]+$/g, '');
  if (!cleaned) return false;
  return DANGLING_SPLIT_EN.has(cleaned.toLowerCase()) || DANGLING_SPLIT_KO.has(cleaned);
}

export function isDanglingCueEnding(text, sourceLang = 'auto') {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  return tokens.length ? isDanglingSplitWord(tokens[tokens.length - 1], sourceLang) : false;
}

export function snapBoundaryToPhrase(words, targetIdx, minIdx, maxIdx, sourceLang = 'auto') {
  if (!Array.isArray(words) || !words.length) return targetIdx;
  const lo = Math.max(0, minIdx);
  const hi = Math.min(words.length - 1, maxIdx);
  const idx = Math.max(lo, Math.min(hi, targetIdx));
  if (idx >= words.length - 1) return words.length - 1;
  const txtAt = (k) => (Array.isArray(words[k]) ? words[k][0] : words[k]?.word || String(words[k] || ''));
  if (!isDanglingSplitWord(txtAt(idx), sourceLang)) return idx;
  for (let step = 1; step <= 4; step++) {
    const cand = idx + step;
    if (cand > hi) break;
    if (cand === words.length - 1 || !isDanglingSplitWord(txtAt(cand), sourceLang)) return cand;
  }
  for (let step = 1; step <= 3; step++) {
    const cand = idx - step;
    if (cand < lo) break;
    if (!isDanglingSplitWord(txtAt(cand), sourceLang)) return cand;
  }
  return idx;
}

export function alignCorrectedWordsToTimings(origW, correctedText) {
  const newTokens = String(correctedText || '').trim().split(/\s+/).filter(Boolean);
  if (!Array.isArray(origW) || !origW.length) {
    return newTokens.map((tok, i) => [tok, Number((i * 0.4).toFixed(2)), Number(((i + 1) * 0.4).toFixed(2))]);
  }
  if (!newTokens.length) return origW;
  if (origW.length === newTokens.length) {
    return origW.map((w, i) => [newTokens[i], Number(w[1]), Number(w[2])]);
  }
  const sentStart = Number(origW[0][1]);
  const sentEnd = Math.max(sentStart + 0.1, Number(origW[origW.length - 1][2]));
  const dt = (sentEnd - sentStart) / Math.max(1, newTokens.length);
  return newTokens.map((tok, i) => [tok, Number((sentStart + i * dt).toFixed(2)), Number((sentStart + (i + 1) * dt).toFixed(2))]);
}

export function extractNumbers(text = '') {
  return (String(text || '').match(/\d+(?:,\d{3})*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, ''));
}

export function normalizeAndAuditCues(cues, { targetLang = 'ko', sourceLang = 'auto', customGlossary = '' } = {}) {
  const info = getLangInfo(targetLang);
  const pairs = parseGlossaryPairs(customGlossary);
  let fixedLines = 0;
  let fixedTimings = 0;
  const glossaryViolations = [];
  const translationeseFlags = [];
  const danglingEnds = [];
  const missingTranslations = [];

  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    const next = cues[i + 1];
    const beforeKo = c.ko || '';
    const gl = enforceGlossaryOnCue(beforeKo, c.en || '', pairs);
    const punctuated = targetLang === 'ko' ? ensureKoreanSentencePunctuation(gl.text, c.en || '', next) : gl.text;
    const wrapped = enforceTwoLineLayout(punctuated, targetLang);
    if (wrapped !== beforeKo) fixedLines++;
    c.ko = wrapped;
    if (gl.violations.length) glossaryViolations.push({ index: i, start: c.start, missing: gl.violations });

    if (next && isDanglingCueEnding(c.en, sourceLang)) {
      const srcTokens = String(c.en || '').trim().split(/\s+/).filter(Boolean);
      const nextTokens = String(next.en || '').trim().split(/\s+/).filter(Boolean);
      const sameSent = c.si != null && next.si === c.si;
      if (sameSent && srcTokens.length >= 2 && nextTokens.length >= 1 && nextTokens.length <= 2) {
        c.en = `${srcTokens.join(' ')} ${nextTokens.shift()}`.trim();
        next.en = nextTokens.join(' ').trim();
      } else if (sameSent && srcTokens.length >= 2 && nextTokens.length >= 1) {
        const moved = srcTokens.pop();
        c.en = srcTokens.join(' ').trim();
        next.en = `${moved} ${nextTokens.join(' ')}`.trim();
      }
      if (isDanglingCueEnding(c.en, sourceLang)) danglingEnds.push({ index: i, start: c.start, en: c.en });
    }

    const maxEnd = next ? Math.max(c.start + 0.5, next.start) : Infinity;
    let start = Number((+c.start).toFixed(2));
    let end = Number((+c.end).toFixed(2));
    const dur = end - start;
    if (dur < info.minDur && maxEnd > start + 0.5) {
      end = Number(Math.min(maxEnd, start + info.minDur).toFixed(2));
      fixedTimings++;
    } else if (dur > info.maxDur) {
      end = Number((start + info.maxDur).toFixed(2));
      fixedTimings++;
    }
    if (next && end > next.start) {
      end = Number(Math.max(start + 0.4, next.start).toFixed(2));
      fixedTimings++;
    }
    c.start = start;
    c.end = end;

    const flags = detectTranslationese(c.ko, targetLang);
    if (flags.length) translationeseFlags.push({ index: i, start: c.start, reasons: flags });

    const flatKo = String(c.ko || '').replace(/\s+/g, ' ').trim();
    const flatEn = String(c.en || '').replace(/\s+/g, ' ').trim();
    if (!flatKo || (flatEn.length >= 12 && flatKo === flatEn && sourceLang !== targetLang)) {
      missingTranslations.push({ index: i, start: c.start });
    }
  }

  return {
    targetLang,
    sourceLang,
    totalCues: cues.length,
    fixedLines,
    fixedTimings,
    maxLineCharsLimit: info.maxCharsPerLine || 18,
    overLineCount: cues.filter((c) => {
      const lines = (c.ko || '').split('\n');
      return lines.length > 2 || lines.some((l) => l.length > (info.maxCharsPerLine || 18) + 4);
    }).length,
    danglingCueEndings: danglingEnds.length,
    missingTranslations: missingTranslations.length,
    missingTranslationIndices: missingTranslations.slice(0, 20),
    glossaryViolations,
    translationeseFlags,
    passed: glossaryViolations.length === 0 && danglingEnds.length === 0 && missingTranslations.length === 0 && cues.every((c) => (c.ko || '').split('\n').length <= 2),
  };
}
