// Canonical deterministic Motion-Graphics Mix engine (browser + Node + headless Chromium).
// Pure ESM, zero Node/external deps. All interpolations are strictly escaped (XSS-safe).

export const MOTION_TEMPLATES = [
  'number',
  'bar_compare',
  'line_compare',
  'steps',
  'keyword',
  'quote',
  'chapter',
  'timeline',
];

export const MOTION_ACCENTS = [
  '#FF5A36', // editorial coral (primary)
  '#2563EB', // sharp blue
  '#0D9488', // crisp teal
  '#D97706', // warm amber
  '#7C3AED', // soft violet
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeNum(val, fallback = 0, min = -1e9, max = 1e9) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeStr(val, maxLen = 180) {
  return String(val ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, maxLen);
}

function safeColor(val, idx = 0) {
  const s = String(val ?? '').trim();
  return HEX_COLOR_RE.test(s) ? s : MOTION_ACCENTS[idx % MOTION_ACCENTS.length];
}

// Strict whitelist of minimal inline SVG icon paths (no arbitrary HTML/SVG injection possible).
const ICON_PATHS = {
  Rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>',
  Sparkles: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/>',
  Globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  Clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  TrendingUp: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  Layers: '<path d="M12 2l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5M3 17l9 5 9-5"/>',
  Target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  Cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  Check: '<path d="M5 12l5 5L20 7"/>',
  Zap: '<path d="M13 2L3 14h8l-1 8 10-12h-8l1-8z"/>',
  Compass: '<circle cx="12" cy="12" r="9"/><polygon points="16 8 14 14 8 16 10 10 16 8"/>',
  Building: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 8h2M13 8h2M9 12h2M13 12h2M9 16h6"/>',
  Database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/>',
  Wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2-2 2.6-2.6z"/>',
};

function iconSvg(name) {
  const inner = ICON_PATHS[name] || ICON_PATHS.Sparkles;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const TEMPLATE_LABELS = {
  en: {
    number: 'By the numbers',
    bar_compare: 'Comparison',
    line_compare: 'Trend',
    steps: 'Process',
    keyword: 'Concept',
    quote: 'Quote',
    gist: 'Key point',
    chapter: 'Chapter',
    timeline: 'Timeline',
  },
  ko: {
    number: '숫자로 보기',
    bar_compare: '수치 비교',
    line_compare: '추이',
    steps: '단계 흐름',
    keyword: '핵심 개념',
    quote: '인용',
    gist: '요지',
    chapter: '챕터',
    timeline: '타임라인',
  },
};

export function getTemplateLabel(type, lang = 'en') {
  const key = String(lang || 'en').startsWith('ko') ? 'ko' : 'en';
  return (TEMPLATE_LABELS[key][type] || TEMPLATE_LABELS[key].keyword);
}

/**
 * Formats a number prefix cleanly, inserting a space after word/Hangul prefixes like "약" -> "약 ".
 */
function formatNumberPrefix(prefix = '') {
  const raw = String(prefix ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, 12);
  if (!raw) return '';
  if (/\s$/.test(raw)) return raw;
  // Insert space after letters or Hangul syllables (e.g., "약", "approx", "over")
  if (/[A-Za-z\uac00-\ud7af]$/.test(raw) && !/^(?:USD|KRW)$/i.test(raw)) {
    return `${raw} `;
  }
  return raw;
}

/**
 * Validates and sanitizes an untrusted MotionScene array (from LLM, HTTP API, or file import).
 */
export function validateMotionDoc(rawInput, { duration = 3600, maxScenes = 24 } = {}) {
  const rawScenes = Array.isArray(rawInput)
    ? rawInput
    : Array.isArray(rawInput?.scenes)
      ? rawInput.scenes
      : [];
  const maxDur = Math.max(10, safeNum(duration, 3600, 10, 86400));
  const out = [];

  for (let i = 0; i < rawScenes.length && out.length < maxScenes; i++) {
    const s = rawScenes[i];
    if (!s || typeof s !== 'object') continue;
    const type = MOTION_TEMPLATES.includes(s.type) ? s.type : 'keyword';
    const start = Number(safeNum(s.start, i * 10, 0, Math.max(0, maxDur - 2)).toFixed(2));
    const endRaw = safeNum(s.end, start + 6, start + 2.2, Math.min(maxDur, start + 22));
    const end = Number(Math.max(start + 2.2, Math.min(maxDur, endRaw)).toFixed(2));
    if (end - start < 2.0) continue;

    const evidenceCueIds = Array.isArray(s.evidenceCueIds)
      ? [...new Set(s.evidenceCueIds.map((id) => Number(id)).filter((n) => Number.isInteger(n) && n >= 0))].slice(0, 12)
      : undefined;
    const numericEvidence = Array.isArray(s.numericEvidence)
      ? s.numericEvidence
          .slice(0, 12)
          .filter((e) => e && Number.isFinite(Number(e.value)) && Number.isInteger(Number(e.cueId)) && Number(e.cueId) >= 0)
          .map((e) => ({ value: Number(e.value), cueId: Number(e.cueId), quote: safeStr(e.quote || '', 80) }))
      : undefined;

    const base = {
      id: safeStr(s.id || `mg_${i + 1}`, 32).replace(/[^a-zA-Z0-9_-]/g, '_') || `mg_${i + 1}`,
      type,
      start,
      end,
      accent: safeColor(s.accent, i),
      kicker: safeStr(s.kicker || '', 28),
      title: safeStr(s.title || '', 36),
      subtitle: safeStr(s.subtitle || '', 64),
      sourceNote: safeStr(s.sourceNote || '', 44),
      ...(evidenceCueIds !== undefined ? { evidenceCueIds } : {}),
      ...(numericEvidence !== undefined ? { numericEvidence } : {}),
    };

    if (type === 'number') {
      const suffix = String(s.suffix ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, 12);
      const val = safeNum(s.value, 0, -1e12, 1e12);
      const total = Number.isFinite(Number(s.total)) && Number(s.total) > 0 ? Number(s.total) : null;
      // R5: NO arbitrary progress bar unless explicitly evidenced (percent 0..100 or grounded value/total)
      const derivedBarPct = /%/.test(suffix) && val >= 0 && val <= 100
        ? val
        : total !== null && val >= 0 && val <= total
          ? Math.round((val / total) * 100)
          : null;
      out.push({
        ...base,
        value: val,
        decimals: Math.floor(safeNum(s.decimals, 0, 0, 3)),
        prefix: formatNumberPrefix(s.prefix || ''),
        suffix,
        label: safeStr(s.label || base.title || 'Metric', 28),
        subtitle: safeStr(s.subtitle || '', 70),
        ...(total !== null ? { total } : {}),
        ...(derivedBarPct !== null ? { barPct: derivedBarPct } : {}),
      });
    } else if (type === 'bar_compare') {
      const bars = (Array.isArray(s.bars) ? s.bars : [])
        .slice(0, 4)
        .map((b) => ({
          label: safeStr(b?.label || '', 16),
          value: safeNum(b?.value, 1, 0, 1e9),
          display: safeStr(b?.display || String(safeNum(b?.value, 0)), 12),
          highlight: Boolean(b?.highlight),
        }))
        .filter((b) => b.label);
      if (bars.length < 2) continue;
      out.push({ ...base, bars, unit: safeStr(s.unit || '', 16) });
    } else if (type === 'line_compare') {
      const rawSeries = Array.isArray(s.series) && s.series.length
        ? s.series
        : Array.isArray(s.points)
          ? [{ label: safeStr(base.title || 'Series', 16), points: s.points, color: base.accent }]
          : [];
      const series = rawSeries
        .slice(0, 2)
        .map((sr, si) => ({
          label: safeStr(sr?.label || `Series ${si + 1}`, 16),
          points: (Array.isArray(sr?.points) ? sr.points : []).slice(0, 10).map((v) => safeNum(v, 0, -1e9, 1e9)),
          color: safeColor(sr?.color, i + si),
        }))
        .filter((sr) => sr.points.length >= 2);
      if (!series.length) continue;
      const xLabels = (Array.isArray(s.xLabels) ? s.xLabels : []).slice(0, 10).map((l) => safeStr(l, 10));
      const marks = (Array.isArray(s.marks) ? s.marks : [])
        .slice(0, 3)
        .map((mk) => ({
          index: Math.floor(safeNum(mk?.index, 0, 0, series[0].points.length - 1)),
          label: safeStr(mk?.label || '', 12),
        }))
        .filter((mk) => mk.label);
      out.push({ ...base, series, xLabels, marks, unit: safeStr(s.unit || '', 14) });
    } else if (type === 'steps') {
      const steps = (Array.isArray(s.steps) ? s.steps : [])
        .slice(0, 4)
        .map((st) => ({
          label: safeStr(st?.label || '', 14),
          note: safeStr(st?.note || '', 24),
          icon: ICON_PATHS[st?.icon] ? st.icon : 'Sparkles',
        }))
        .filter((st) => st.label);
      if (steps.length < 2) continue;
      out.push({ ...base, steps });
    } else if (type === 'keyword') {
      const tags = (Array.isArray(s.tags) ? s.tags : []).slice(0, 3).map((t) => safeStr(t, 14)).filter(Boolean);
      out.push({
        ...base,
        term: safeStr(s.term || base.title || '', 32),
        definition: safeStr(s.definition || base.subtitle || '', 96),
        icon: ICON_PATHS[s.icon] ? s.icon : 'Sparkles',
        tags,
      });
    } else if (type === 'quote') {
      const text = safeStr(s.text || base.title || '', 90);
      if (!text) continue;
      const isVerbatim = Boolean(s.isVerbatim);
      out.push({
        ...base,
        text,
        highlight: safeStr(s.highlight || '', 24),
        // R5: NEVER attribute a paraphrase to a real person's name!
        author: isVerbatim ? safeStr(s.author || '', 28) : '',
        isVerbatim,
      });
    } else if (type === 'chapter') {
      out.push({
        ...base,
        chapterNo: Math.floor(safeNum(s.chapterNo, i + 1, 1, 99)),
        title: safeStr(s.title || `Section ${i + 1}`, 36),
        subtitle: safeStr(s.subtitle || '', 64),
      });
    } else if (type === 'timeline') {
      const events = (Array.isArray(s.events) ? s.events : [])
        .slice(0, 4)
        .map((ev) => ({
          date: safeStr(ev?.date || '', 12),
          label: safeStr(ev?.label || '', 18),
          note: safeStr(ev?.note || '', 26),
        }))
        .filter((ev) => ev.date || ev.label);
      if (events.length < 2) continue;
      out.push({ ...base, events });
    }
  }

  // Sort chronologically and avoid overlaps cleanly
  out.sort((a, b) => a.start - b.start);
  for (let i = 1; i < out.length; i++) {
    if (out[i].start < out[i - 1].end) {
      const gap = 0.25;
      if (out[i - 1].end - out[i - 1].start > 3.2) {
        out[i - 1].end = Number(Math.max(out[i - 1].start + 2.2, out[i].start - gap).toFixed(2));
      } else {
        out[i].start = Number((out[i - 1].end + gap).toFixed(2));
        if (out[i].end <= out[i].start + 2.2) out[i].end = Number(Math.min(maxDur, out[i].start + 2.5).toFixed(2));
      }
    }
  }

  return out.filter((s) => s.end - s.start >= 2.0);
}

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
const easeInCubic = (x) => Math.pow(clamp(x), 3);

function formatCounter(val, decimals = 0, suffix = '', targetVal = val) {
  const num = Number(val || 0);
  const tgt = Number(targetVal ?? num);
  // Years (e.g. 2028, 2028년) must never display a thousands comma like "2,028년"
  const isYear = decimals === 0 && tgt >= 1900 && tgt <= 2100 && /^(?:년|yr|years?)?$/i.test(String(suffix || '').trim());
  if (isYear) return String(Math.round(num));
  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function renderCardBody(scene, u, dur, isVertical, lang, exitP) {
  const c = safeColor(scene.accent);
  // Staggered sequential entry (150-400ms ease-out cubic) multiplied by smooth exit
  const p = (delay, len = 0.34) => easeOutCubic(clamp((u - delay) / Math.max(0.15, len))) * exitP;
  const type = scene.type;

  if (type === 'number') {
    const numP = easeOutCubic(clamp((u - 0.12) / 0.85));
    const targetVal = safeNum(scene.value, 0);
    const display = `${esc(scene.prefix)}${formatCounter(targetVal * numP, scene.decimals || 0, scene.suffix, targetVal)}${esc(scene.suffix)}`;
    const hasDerivedBar = Number.isFinite(Number(scene.barPct));
    const barP = easeOutCubic(clamp((u - 0.22) / 0.65));
    const barW = hasDerivedBar ? (safeNum(scene.barPct, 0, 0, 100) * barP).toFixed(2) : '0';
    const shineX = ((u * 55) % 140) - 20;
    const barHtml = hasDerivedBar
      ? `<div class="sdm-bar-track"><div class="sdm-bar-fill" style="width:${barW}%;background:${c}"><i class="sdm-shine" style="left:${shineX.toFixed(1)}%"></i></div></div>`
      : '';
    if (!isVertical) {
      return `
        <div class="sdm-num-band">
          <div class="sdm-num-left" style="opacity:${p(0.06, 0.3).toFixed(3)};transform:translateY(${((1 - p(0.06, 0.3)) * 10).toFixed(1)}px)">
            <div class="sdm-num">${display}</div>
            ${barHtml}
          </div>
          <div class="sdm-num-right">
            <div class="sdm-label" style="opacity:${p(0.18, 0.3).toFixed(3)};transform:translateX(${((1 - p(0.18, 0.3)) * 12).toFixed(1)}px)">${esc(scene.label)}</div>
            ${scene.subtitle ? `<div class="sdm-sub" style="opacity:${p(0.32, 0.32).toFixed(3)}">${esc(scene.subtitle)}</div>` : ''}
          </div>
        </div>`;
    }
    return `
      <div class="sdm-center">
        <div class="sdm-num" style="opacity:${p(0.06, 0.28).toFixed(3)};transform:translateY(${((1 - p(0.06, 0.3)) * 12).toFixed(1)}px)">${display}</div>
        <div class="sdm-label" style="opacity:${p(0.2, 0.32).toFixed(3)}">${esc(scene.label)}</div>
        ${barHtml}
        ${scene.subtitle ? `<div class="sdm-sub" style="opacity:${p(0.34, 0.32).toFixed(3)}">${esc(scene.subtitle)}</div>` : ''}
      </div>`;
  }

  if (type === 'bar_compare') {
    const bars = (scene.bars || []).slice(0, isVertical ? 5 : 4);
    const maxVal = Math.max(1e-6, ...bars.map((b) => safeNum(b.value, 0, 0)));
    const rows = bars.map((b, k) => {
      const bp = p(0.14 + k * 0.1, 0.4);
      const pct = Math.max(4, (safeNum(b.value, 0, 0) / maxVal) * 100 * bp);
      const pulse = b.highlight ? (0.9 + 0.1 * Math.sin(u * 4.2 + k)) : 1;
      const barBg = b.highlight ? c : 'rgba(255,255,255,0.34)';
      return `
        <div class="sdm-bc-row" style="opacity:${bp.toFixed(3)};transform:translateX(${((1 - bp) * 8).toFixed(1)}px)">
          <div class="sdm-bc-lab">${esc(b.label)}</div>
          <div class="sdm-bc-track">
            <div class="sdm-bc-fill" style="width:${pct.toFixed(1)}%;background:${barBg};opacity:${pulse.toFixed(3)}"></div>
          </div>
          <div class="sdm-bc-val" style="color:${b.highlight ? c : '#F4F3EF'}">${esc(b.display)}</div>
        </div>`;
    }).join('');
    return `
      <div class="sdm-stack">
        ${scene.title ? `<div class="sdm-title" style="opacity:${p(0.06, 0.28).toFixed(3)}">${esc(scene.title)}</div>` : ''}
        <div class="sdm-bc">${rows}</div>
        ${scene.subtitle || scene.unit ? `<div class="sdm-sub" style="opacity:${p(0.32, 0.3).toFixed(3)}">${esc(scene.subtitle || scene.unit)}</div>` : ''}
      </div>`;
  }

  if (type === 'line_compare') {
    const series = scene.series || [];
    const allPts = series.flatMap((sr) => sr.points || []);
    const lo = Math.min(...allPts);
    const hi = Math.max(...allPts);
    const span = Math.max(1e-6, hi - lo);
    const padLo = lo - span * 0.12;
    const padHi = hi + span * 0.16;
    const W = isVertical ? 600 : 860;
    const H = isVertical ? 250 : 155;
    const drawP = easeOutCubic(clamp((u - 0.16) / Math.min(1.5, dur * 0.42)));

    const gridLines = [0.25, 0.5, 0.75].map((f) => {
      const y = (H * f).toFixed(1);
      return `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="rgba(255,255,255,0.12)" stroke-dasharray="4 6"/>`;
    }).join('');

    const paths = series.map((sr, si) => {
      const pts = sr.points;
      const d = pts.map((v, k) => {
        const x = (k / Math.max(1, pts.length - 1)) * (W - 24) + 12;
        const y = H - ((v - padLo) / (padHi - padLo)) * (H - 24) - 12;
        return `${k ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
      }).join('');
      const lastK = Math.min(pts.length - 1, Math.round(drawP * (pts.length - 1)));
      const dotX = (lastK / Math.max(1, pts.length - 1)) * (W - 24) + 12;
      const dotY = H - ((pts[lastK] - padLo) / (padHi - padLo)) * (H - 24) - 12;
      const pulseR = 5.2 + Math.sin(u * 5 + si) * 1.4;
      return `
        <path d="${d}" fill="none" stroke="${safeColor(sr.color, si)}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${(1 - drawP).toFixed(3)}" opacity="${exitP.toFixed(3)}"/>
        <circle cx="${dotX.toFixed(1)}" cy="${dotY.toFixed(1)}" r="${pulseR.toFixed(1)}" fill="${safeColor(sr.color, si)}" opacity="${drawP > 0.05 ? exitP.toFixed(3) : '0'}"/>`;
    }).join('');

    const marks = (scene.marks || []).map((mk) => {
      const sr = series[0];
      const k = Math.min(sr.points.length - 1, Math.max(0, mk.index));
      const x = (k / Math.max(1, sr.points.length - 1)) * (W - 24) + 12;
      const y = H - ((sr.points[k] - padLo) / (padHi - padLo)) * (H - 24) - 12;
      const show = drawP >= k / Math.max(1, sr.points.length - 1) - 0.04 ? exitP : 0;
      return `<g opacity="${show.toFixed(3)}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#fff"/><text x="${x.toFixed(1)}" y="${Math.max(14, y - 10).toFixed(1)}" fill="#fff" font-size="14" font-weight="700" text-anchor="middle">${esc(mk.label)}</text></g>`;
    }).join('');

    const legend = series.map((sr, si) => `<span class="sdm-leg"><i style="background:${safeColor(sr.color, si)}"></i>${esc(sr.label)}</span>`).join('');
    const xFirst = esc(scene.xLabels?.[0] || '');
    const xLast = esc(scene.xLabels?.[scene.xLabels.length - 1] || '');
    return `
      <div class="sdm-stack">
        <div class="sdm-title-row">
          ${scene.title ? `<div class="sdm-title" style="opacity:${p(0.05, 0.28).toFixed(3)}">${esc(scene.title)}</div>` : ''}
          <div class="sdm-legend">${legend}</div>
        </div>
        <svg class="sdm-line-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${gridLines}${paths}${marks}</svg>
        <div class="sdm-axis-row"><span>${xFirst}</span><span>${esc(scene.unit)}</span><span>${xLast}</span></div>
      </div>`;
  }

  if (type === 'steps') {
    const steps = scene.steps || [];
    const activeIdx = Math.floor((u * 1.15) % Math.max(1, steps.length));
    const nodes = steps.map((st, k) => {
      const sp = p(0.1 + k * 0.14, 0.32);
      const isActive = u > 0.6 && k === activeIdx;
      const scale = (0.95 + 0.05 * sp) * (isActive ? 1.03 : 1);
      const arrow = k > 0
        ? `<div class="sdm-arrow" style="opacity:${sp.toFixed(3)}"><span style="background:${c}"></span></div>`
        : '';
      return `${arrow}
        <div class="sdm-step${isActive ? ' is-active' : ''}" style="opacity:${sp.toFixed(3)};transform:translateY(${((1 - sp) * 8).toFixed(1)}px) scale(${scale.toFixed(3)});${isActive ? `border-color:${c};background:rgba(255,255,255,0.11);` : ''}">
          <div class="sdm-step-num" style="background:${isActive ? c : 'rgba(255,255,255,0.16)'};color:${isActive ? '#fff' : '#F4F3EF'}">${k + 1}</div>
          <div class="sdm-step-ic" style="color:${c}">${iconSvg(st.icon)}</div>
          <div class="sdm-step-copy">
            <div class="sdm-step-lab">${esc(st.label)}</div>
            ${st.note ? `<div class="sdm-step-note">${esc(st.note)}</div>` : ''}
          </div>
        </div>`;
    }).join('');
    return `
      <div class="sdm-stack">
        ${scene.title ? `<div class="sdm-title" style="opacity:${p(0.05, 0.28).toFixed(3)}">${esc(scene.title)}</div>` : ''}
        <div class="sdm-steps${isVertical ? ' is-vertical' : ''}">${nodes}</div>
      </div>`;
  }

  if (type === 'keyword') {
    const rot = (u * 20).toFixed(1);
    const tags = (scene.tags || []).map((tg, k) =>
      `<span class="sdm-tag" style="opacity:${p(0.34 + k * 0.08, 0.26).toFixed(3)};border-color:${c}66">${esc(tg)}</span>`
    ).join('');
    return `
      <div class="sdm-kw${isVertical ? ' is-vertical' : ''}">
        <div class="sdm-kw-ring" style="opacity:${p(0.06, 0.28).toFixed(3)}">
          <svg viewBox="0 0 100 100" class="sdm-orbit" style="transform:rotate(${rot}deg)"><circle cx="50" cy="50" r="46" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="6 8" opacity="0.75"/></svg>
          <div class="sdm-kw-ic" style="background:${c}24;color:${c};border-color:${c}">${iconSvg(scene.icon)}</div>
        </div>
        <div class="sdm-kw-copy">
          <div class="sdm-kw-term" style="opacity:${p(0.12, 0.3).toFixed(3)};transform:translateX(${((1 - p(0.12, 0.3)) * 14).toFixed(1)}px)">${esc(scene.term || scene.title)}</div>
          <div class="sdm-kw-line" style="background:${c};transform:scaleX(${p(0.22, 0.3).toFixed(3)})"></div>
          <div class="sdm-kw-def" style="opacity:${p(0.28, 0.32).toFixed(3)}">${esc(scene.definition || scene.subtitle)}</div>
          ${tags ? `<div class="sdm-tags">${tags}</div>` : ''}
        </div>
      </div>`;
  }

  if (type === 'quote') {
    const hl = String(scene.highlight || '').trim();
    const text = String(scene.text || '');
    let renderedText = esc(text);
    if (hl && text.includes(hl)) {
      const idx = text.indexOf(hl);
      const before = esc(text.slice(0, idx));
      const mid = esc(text.slice(idx, idx + hl.length));
      const after = esc(text.slice(idx + hl.length));
      const sweep = p(0.32, 0.4).toFixed(3);
      renderedText = `${before}<span class="sdm-hl"><i style="background:${c};transform:scaleX(${sweep})"></i><b>${mid}</b></span>${after}`;
    }
    const isVerbatim = Boolean(scene.isVerbatim);
    const quoteBody = isVerbatim
      ? `<span class="sdm-qmark" style="color:${c}">“</span>${renderedText}<span class="sdm-qmark" style="color:${c}">”</span>`
      : renderedText;
    return `
      <div class="sdm-center sdm-quote-wrap">
        <div class="sdm-quote" style="opacity:${p(0.1, 0.32).toFixed(3)};transform:translateY(${((1 - p(0.1, 0.32)) * 8).toFixed(1)}px)">${quoteBody}</div>
        ${isVerbatim && scene.author ? `<div class="sdm-author" style="opacity:${p(0.34, 0.28).toFixed(3)}">— ${esc(scene.author)}</div>` : ''}
      </div>`;
  }

  if (type === 'chapter') {
    const chNo = String(safeNum(scene.chapterNo, 1, 1, 99)).padStart(2, '0');
    const barScale = p(0.12, 0.34).toFixed(3);
    return `
      <div class="sdm-chapter${isVertical ? ' is-vertical' : ''}">
        <div class="sdm-ch-no" style="color:${c};opacity:${p(0.06, 0.3).toFixed(3)};transform:translateY(${((1 - p(0.06, 0.3)) * 10).toFixed(1)}px)">${chNo}</div>
        <div class="sdm-ch-bar" style="background:${c};transform:scaleY(${barScale})"></div>
        <div class="sdm-ch-text">
          <div class="sdm-ch-title" style="opacity:${p(0.18, 0.3).toFixed(3)};transform:translateX(${((1 - p(0.18, 0.3)) * 12).toFixed(1)}px)">${esc(scene.title)}</div>
          ${scene.subtitle ? `<div class="sdm-ch-sub" style="opacity:${p(0.3, 0.32).toFixed(3)}">${esc(scene.subtitle)}</div>` : ''}
        </div>
      </div>`;
  }

  // timeline (real dates / years / quarters only)
  const events = (scene.events || []).slice(0, isVertical ? 5 : 4);
  const activeEv = Math.floor((u * 1.1) % Math.max(1, events.length));
  if (!isVertical) {
    // Clean horizontal milestone rail for compact 16:9 top band
    const itemsHtml = events.map((ev, k) => {
      const ep = p(0.1 + k * 0.12, 0.32);
      const active = u > 0.65 && k === activeEv;
      return `
        <div class="sdm-tlh-item${active ? ' is-active' : ''}" style="opacity:${ep.toFixed(3)};transform:translateY(${((1 - ep) * 8).toFixed(1)}px)">
          <div class="sdm-tl-date" style="color:${c}">${esc(ev.date)}</div>
          <div class="sdm-tl-dot" style="background:${active ? '#fff' : c};box-shadow:0 0 ${active ? 14 : 6}px ${c}"></div>
          <div class="sdm-tl-copy"><b>${esc(ev.label)}</b>${ev.note ? `<small>${esc(ev.note)}</small>` : ''}</div>
        </div>`;
    }).join('');
    return `
      <div class="sdm-stack">
        ${scene.title ? `<div class="sdm-title" style="opacity:${p(0.05, 0.28).toFixed(3)}">${esc(scene.title)}</div>` : ''}
        <div class="sdm-tlh">
          <div class="sdm-tlh-rail" style="background:${c}66;transform:scaleX(${p(0.08, 0.42).toFixed(3)})"></div>
          ${itemsHtml}
        </div>
      </div>`;
  }
  const evHtml = events.map((ev, k) => {
    const ep = p(0.1 + k * 0.12, 0.32);
    const active = u > 0.65 && k === activeEv;
    return `
      <div class="sdm-tl-row${active ? ' is-active' : ''}" style="opacity:${ep.toFixed(3)};transform:translateX(${((1 - ep) * 14).toFixed(1)}px)">
        <div class="sdm-tl-date" style="color:${c}">${esc(ev.date)}</div>
        <div class="sdm-tl-dot" style="background:${active ? '#fff' : c};box-shadow:0 0 ${active ? 14 : 6}px ${c}"></div>
        <div class="sdm-tl-copy">
          <b>${esc(ev.label)}</b>
          ${ev.note ? `<small>${esc(ev.note)}</small>` : ''}
        </div>
      </div>`;
  }).join('');
  return `
    <div class="sdm-stack">
      ${scene.title ? `<div class="sdm-title" style="opacity:${p(0.05, 0.28).toFixed(3)}">${esc(scene.title)}</div>` : ''}
      <div class="sdm-tl">
        <div class="sdm-tl-rail" style="background:${c}55;transform:scaleY(${p(0.08, 0.45).toFixed(3)})"></div>
        ${evHtml}
      </div>
    </div>`;
}

export function getMotionStageCss() {
  return `
  .sdm-stage{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,sans-serif;color:#FAF9F6;container-type:inline-size;box-sizing:border-box}
  .sdm-stage *{box-sizing:border-box;word-break:keep-all}
  .sdm-scrim{position:absolute;left:0;right:0;top:0;height:46%;background:linear-gradient(180deg,rgba(8,8,12,0.52) 0%,rgba(8,8,12,0.22) 64%,rgba(8,8,12,0) 100%);pointer-events:none;z-index:1}
  .sdm-stage.is-vertical .sdm-scrim{height:48%;background:linear-gradient(180deg,rgba(8,8,12,0.58) 0%,rgba(8,8,12,0.2) 72%,rgba(8,8,12,0) 100%)}
  /* R3 16:9: strict editorial top-center band (width <= 1240px, height <= 432px / 40% at 1920x1080) */
  .sdm-card{position:absolute;left:50%;top:3.4%;width:min(72%,1240px);max-width:1240px;max-height:40%;transform:translateX(-50%);background:linear-gradient(155deg,rgba(22,21,26,0.90),rgba(18,17,22,0.86));border:1px solid rgba(251,250,247,0.18);border-radius:1.25cqw;padding:1.25cqw 2cqw 1.15cqw;box-shadow:0 16px 40px rgba(0,0,0,0.40),inset 0 1px 0 rgba(251,250,247,0.08);display:flex;flex-direction:column;overflow:hidden;z-index:2;backdrop-filter:blur(10px);color:#FBFAF7}
  .sdm-stage.is-vertical .sdm-card{left:5.5%;right:5.5%;width:auto;max-width:none;top:8.333%;height:36%;max-height:36%;transform:none;border-radius:3.8cqw;padding:3cqw 4.4cqw;box-shadow:0 24px 56px rgba(0,0,0,0.48)}
  .sdm-card.is-inline{position:relative;left:auto;right:auto;top:auto;width:100%;max-width:none;max-height:none;transform:none !important;border-radius:12px;padding:14px 18px;box-shadow:none;backdrop-filter:none;color:#FBFAF7;font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,sans-serif;box-sizing:border-box}
  .sdm-ambient-wrap{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none;z-index:0}
  .sdm-ambient{position:absolute;top:-40%;bottom:-40%;width:28%;background:linear-gradient(90deg,transparent,rgba(251,250,247,0.055),transparent);transform:skewX(-18deg);pointer-events:none}
  /* Warm editorial Pretendard sentence-case kicker (no monospace dev-slide uppercase!) */
  .sdm-card.is-style-paper{background:rgba(251,250,247,0.95);border-color:rgba(22,21,26,0.18);color:#16151A}
  .sdm-card.is-style-paper .sdm-eyebrow,.sdm-card.is-style-paper .sdm-sub,.sdm-card.is-style-paper .sdm-src,.sdm-card.is-style-paper .sdm-kw-def,.sdm-card.is-style-paper .sdm-author,.sdm-card.is-style-paper .sdm-ch-sub,.sdm-card.is-style-paper .sdm-step-note,.sdm-card.is-style-paper .sdm-tl-copy small,.sdm-card.is-style-paper .sdm-leg,.sdm-card.is-style-paper .sdm-bc-lab{color:#4A4742}
  .sdm-card.is-style-paper .sdm-title,.sdm-card.is-style-paper .sdm-num,.sdm-card.is-style-paper .sdm-label,.sdm-card.is-style-paper .sdm-kw-term,.sdm-card.is-style-paper .sdm-quote,.sdm-card.is-style-paper .sdm-ch-title,.sdm-card.is-style-paper .sdm-step-lab,.sdm-card.is-style-paper .sdm-tl-copy b,.sdm-card.is-style-paper .sdm-bc-val{color:#16151A}
  .sdm-card.is-style-paper .sdm-step,.sdm-card.is-style-paper .sdm-tag{background:rgba(22,21,26,0.05);border-color:rgba(22,21,26,0.14);color:#16151A}
  .sdm-card.is-style-minimal{background:rgba(16,15,20,0.68);border-color:rgba(255,255,255,0.12);backdrop-filter:blur(6px)}
  .sdm-card.is-font-system{font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Segoe UI",sans-serif}
  .sdm-card.is-font-serif .sdm-title,.sdm-card.is-font-serif .sdm-quote,.sdm-card.is-font-serif .sdm-kw-term,.sdm-card.is-font-serif .sdm-ch-title{font-family:Georgia,"Noto Serif KR",serif}
  .sdm-eyebrow{display:flex;align-items:center;gap:0.5em;font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,sans-serif;font-size:1.08cqw;font-weight:600;letter-spacing:-0.01em;text-transform:none;color:rgba(251,250,247,0.84);margin-bottom:0.55cqw;position:relative;z-index:2}
  .sdm-stage.is-vertical .sdm-eyebrow{font-size:2.65cqw;margin-bottom:1.9cqw}
  .sdm-card.is-inline .sdm-eyebrow{font-size:12px;margin-bottom:7px}
  .sdm-live-dot{width:0.52em;height:0.52em;border-radius:50%;display:inline-block;flex:none}
  .sdm-body{flex:1;display:flex;align-items:center;justify-content:center;min-height:0;position:relative;z-index:2}
  .sdm-src{font-size:0.9cqw;color:rgba(255,255,255,0.52);text-align:right;margin-top:0.45cqw;position:relative;z-index:2}
  .sdm-stage.is-vertical .sdm-src{font-size:2.05cqw;margin-top:1.4cqw}
  .sdm-card.is-inline .sdm-src{font-size:10.5px;margin-top:6px}
  .sdm-center{display:flex;flex-direction:column;align-items:center;text-align:center;width:100%}
  .sdm-stack{display:flex;flex-direction:column;justify-content:center;width:100%;height:100%;gap:0.85cqw}
  .sdm-stage.is-vertical .sdm-stack{gap:1.8cqw}
  .sdm-title{font-size:2.05cqw;font-weight:800;letter-spacing:-0.025em;line-height:1.18;color:#fff}
  .sdm-stage.is-vertical .sdm-title{font-size:4.1cqw}
  .sdm-card.is-inline .sdm-title{font-size:17px}
  .sdm-title-row{display:flex;justify-content:space-between;align-items:baseline;gap:1.4cqw;flex-wrap:wrap}
  .sdm-sub{font-size:1.28cqw;color:rgba(255,255,255,0.78);line-height:1.38;font-weight:500}
  .sdm-stage.is-vertical .sdm-sub{font-size:3cqw}
  .sdm-card.is-inline .sdm-sub{font-size:12.5px}
  /* Number (horizontal compact band on 16:9) */
  .sdm-num-band{display:grid;grid-template-columns:auto 1fr;gap:2.8cqw;align-items:center;width:100%}
  .sdm-num-left{display:flex;flex-direction:column;align-items:flex-start;min-width:14cqw}
  .sdm-num-right{min-width:0;display:flex;flex-direction:column;gap:0.45cqw;border-left:1px solid rgba(255,255,255,0.16);padding-left:2.4cqw}
  .sdm-num{font-family:JBM,ui-monospace,monospace;font-size:4.9cqw;font-weight:800;line-height:0.96;letter-spacing:-0.04em;color:#fff;white-space:nowrap}
  .sdm-stage.is-vertical .sdm-num{font-size:13.8cqw}
  .sdm-card.is-inline .sdm-num{font-size:34px}
  .sdm-label{font-size:1.95cqw;font-weight:750;color:#F4F3EF;line-height:1.22}
  .sdm-stage.is-vertical .sdm-label{font-size:4.9cqw;margin-top:2cqw}
  .sdm-card.is-inline .sdm-label{font-size:16px}
  .sdm-bar-track{width:100%;height:0.65cqw;background:rgba(255,255,255,0.14);border-radius:99px;margin-top:0.85cqw;overflow:hidden;position:relative}
  .sdm-stage.is-vertical .sdm-bar-track{width:84%;height:2cqw;margin:2.8cqw 0 2cqw}
  .sdm-bar-fill{height:100%;border-radius:99px;position:relative;overflow:hidden}
  .sdm-shine{position:absolute;top:0;bottom:0;width:24%;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.55),transparent)}
  /* Bars */
  .sdm-bc{display:flex;flex-direction:column;gap:0.78cqw;width:100%}
  .sdm-stage.is-vertical .sdm-bc{gap:2.5cqw}
  .sdm-bc-row{display:grid;grid-template-columns:24% 1fr 16%;gap:1.5cqw;align-items:center}
  .sdm-stage.is-vertical .sdm-bc-row{grid-template-columns:28% 1fr 20%;gap:2.4cqw}
  .sdm-bc-lab{font-size:1.35cqw;font-weight:600;color:rgba(255,255,255,0.9);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sdm-stage.is-vertical .sdm-bc-lab{font-size:3.1cqw}
  .sdm-bc-track{height:1.55cqw;background:rgba(255,255,255,0.12);border-radius:0.55cqw;overflow:hidden}
  .sdm-stage.is-vertical .sdm-bc-track{height:4.2cqw;border-radius:1.4cqw}
  .sdm-bc-fill{height:100%;border-radius:0.55cqw}
  .sdm-bc-val{font-family:JBM,ui-monospace,monospace;font-size:1.4cqw;font-weight:800;white-space:nowrap}
  .sdm-stage.is-vertical .sdm-bc-val{font-size:3.3cqw}
  /* Line */
  .sdm-line-svg{width:100%;max-height:14cqw;flex:1;min-height:0;overflow:visible}
  .sdm-stage.is-vertical .sdm-line-svg{max-height:none}
  .sdm-legend{display:flex;gap:1.4cqw;font-size:1.15cqw;color:rgba(255,255,255,0.82)}
  .sdm-stage.is-vertical .sdm-legend{font-size:2.7cqw}
  .sdm-leg{display:inline-flex;align-items:center;gap:0.4em;font-weight:600}
  .sdm-leg i{width:0.7em;height:0.7em;border-radius:50%;display:inline-block}
  .sdm-axis-row{display:flex;justify-content:space-between;font-family:JBM,ui-monospace,monospace;font-size:1.05cqw;color:rgba(255,255,255,0.58)}
  .sdm-stage.is-vertical .sdm-axis-row{font-size:2.5cqw}
  /* Steps */
  .sdm-steps{display:flex;align-items:stretch;justify-content:center;gap:0.55cqw;width:100%}
  .sdm-steps.is-vertical{flex-direction:column;gap:1.1cqw}
  .sdm-step{flex:1;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.16);border-radius:1cqw;padding:1.05cqw 1.15cqw;display:flex;align-items:center;text-align:left;position:relative;gap:0.85cqw}
  .sdm-steps.is-vertical .sdm-step{padding:1.45cqw 2.2cqw;gap:1.9cqw;border-radius:2cqw;flex:none}
  .sdm-step-num{flex:none;width:2cqw;height:2cqw;border-radius:50%;display:grid;place-items:center;font-family:JBM,ui-monospace,monospace;font-size:1.1cqw;font-weight:800}
  .sdm-steps.is-vertical .sdm-step-num{width:4.2cqw;height:4.2cqw;font-size:2.3cqw}
  .sdm-step-ic{width:2.1cqw;height:2.1cqw;flex:none}
  .sdm-steps.is-vertical .sdm-step-ic{width:3.8cqw;height:3.8cqw}
  .sdm-step-copy{min-width:0;flex:1}
  .sdm-step-lab{font-size:1.4cqw;font-weight:800;color:#fff;line-height:1.2}
  .sdm-steps.is-vertical .sdm-step-lab{font-size:3.05cqw}
  .sdm-step-note{font-size:1.08cqw;color:rgba(255,255,255,0.72);line-height:1.28;margin-top:0.2cqw}
  .sdm-steps.is-vertical .sdm-step-note{font-size:2.2cqw}
  .sdm-arrow{width:1.6cqw;display:flex;align-items:center;justify-content:center;flex:none}
  .sdm-arrow span{display:block;width:100%;height:0.22cqw;border-radius:99px;opacity:0.75}
  .sdm-steps.is-vertical .sdm-arrow{display:none}
  /* Keyword */
  .sdm-kw{display:flex;align-items:center;gap:2.1cqw;width:100%;text-align:left}
  .sdm-kw.is-vertical{flex-direction:column;text-align:center;gap:1.6cqw}
  .sdm-kw-ring{position:relative;width:8.6cqw;height:8.6cqw;flex:none;display:grid;place-items:center}
  .sdm-kw.is-vertical .sdm-kw-ring{width:13.5cqw;height:13.5cqw}
  .sdm-card.is-inline .sdm-kw-ring{width:54px;height:54px}
  .sdm-orbit{position:absolute;inset:0;width:100%;height:100%}
  .sdm-kw-ic{width:6.1cqw;height:6.1cqw;border-radius:50%;border:1.5px solid;display:grid;place-items:center;padding:1.5cqw}
  .sdm-kw.is-vertical .sdm-kw-ic{width:10cqw;height:10cqw;padding:2.2cqw}
  .sdm-card.is-inline .sdm-kw-ic{width:40px;height:40px;padding:9px}
  .sdm-kw-ic svg{width:100%;height:100%}
  .sdm-kw-copy{flex:1;min-width:0}
  .sdm-kw-term{font-size:2.6cqw;font-weight:900;letter-spacing:-0.028em;line-height:1.12;color:#fff}
  .sdm-kw.is-vertical .sdm-kw-term{font-size:4.7cqw}
  .sdm-card.is-inline .sdm-kw-term{font-size:19px}
  .sdm-kw-line{height:0.28cqw;width:36%;margin:0.65cqw 0;transform-origin:left;border-radius:99px}
  .sdm-kw.is-vertical .sdm-kw-line{height:0.55cqw;margin:1.2cqw auto;width:44%;transform-origin:center}
  .sdm-kw-def{font-size:1.45cqw;line-height:1.4;color:rgba(255,255,255,0.88);font-weight:500}
  .sdm-kw.is-vertical .sdm-kw-def{font-size:2.8cqw;line-height:1.34}
  .sdm-card.is-inline .sdm-kw-def{font-size:13.5px}
  .sdm-tags{display:flex;gap:0.6cqw;flex-wrap:wrap;margin-top:0.75cqw}
  .sdm-kw.is-vertical .sdm-tags{justify-content:center;gap:1.1cqw;margin-top:1.4cqw}
  .sdm-tag{font-size:1.05cqw;font-weight:600;border:1px solid;border-radius:99px;padding:0.24cqw 0.78cqw;color:#F4F3EF;background:rgba(255,255,255,0.06)}
  .sdm-stage.is-vertical .sdm-tag{font-size:2.15cqw;padding:0.5cqw 1.5cqw}
  /* Quote */
  .sdm-quote-wrap{max-width:94%;gap:0.45cqw}
  .sdm-qmark{font-family:Georgia,serif;font-size:1.25em;line-height:0;font-weight:700;margin:0 0.08em}
  .sdm-quote{font-size:2.25cqw;font-weight:800;line-height:1.36;letter-spacing:-0.02em;color:#fff}
  .sdm-stage.is-vertical .sdm-quote{font-size:5.2cqw;line-height:1.42}
  .sdm-card.is-inline .sdm-quote{font-size:16.5px}
  .sdm-hl{position:relative;display:inline-block;padding:0 0.14em;z-index:0}
  .sdm-hl i{position:absolute;inset:0.08em 0;border-radius:0.15em;z-index:-1;transform-origin:left}
  .sdm-hl b{color:#fff;font-weight:900}
  .sdm-author{font-size:1.22cqw;color:rgba(255,255,255,0.74);margin-top:0.55cqw;font-weight:600}
  .sdm-stage.is-vertical .sdm-author{font-size:3cqw;margin-top:2.2cqw}
  /* Chapter */
  .sdm-chapter{display:flex;align-items:center;gap:2.2cqw;width:100%;justify-content:center;text-align:left}
  .sdm-chapter.is-vertical{flex-direction:column;text-align:center;gap:2.4cqw}
  .sdm-ch-no{font-family:JBM,ui-monospace,monospace;font-size:5.6cqw;font-weight:800;line-height:0.9;letter-spacing:-0.05em;flex:none}
  .sdm-chapter.is-vertical .sdm-ch-no{font-size:17cqw}
  .sdm-card.is-inline .sdm-ch-no{font-size:34px}
  .sdm-ch-bar{width:0.36cqw;height:5.8cqw;border-radius:99px;transform-origin:top;flex:none}
  .sdm-chapter.is-vertical .sdm-ch-bar{width:28%;height:0.8cqw;transform-origin:center}
  .sdm-ch-text{min-width:0;flex:1}
  .sdm-ch-title{font-size:2.65cqw;font-weight:900;line-height:1.15;letter-spacing:-0.028em}
  .sdm-chapter.is-vertical .sdm-ch-title{font-size:6.4cqw}
  .sdm-card.is-inline .sdm-ch-title{font-size:19px}
  .sdm-ch-sub{font-size:1.38cqw;color:rgba(255,255,255,0.78);margin-top:0.45cqw;line-height:1.35}
  .sdm-chapter.is-vertical .sdm-ch-sub{font-size:3.3cqw}
  .sdm-card.is-inline .sdm-ch-sub{font-size:13px}
  /* Timeline (horizontal compact on 16:9, vertical rail on 9:16) */
  .sdm-tlh{position:relative;display:flex;justify-content:space-between;gap:1.4cqw;padding-top:0.4cqw}
  .sdm-tlh-rail{position:absolute;left:4%;right:4%;top:2.75cqw;height:0.22cqw;transform-origin:left;border-radius:99px}
  .sdm-tlh-item{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;text-align:center;gap:0.45cqw;min-width:0}
  .sdm-tl{position:relative;display:flex;flex-direction:column;gap:2.2cqw;padding-left:0}
  .sdm-tl-rail{position:absolute;left:22.2cqw;top:0.5cqw;bottom:0.5cqw;width:0.55cqw;transform-origin:top;border-radius:99px}
  .sdm-tl-row{display:flex;align-items:center;gap:2.8cqw;position:relative}
  .sdm-tl-date{font-family:JBM,ui-monospace,monospace;font-size:1.18cqw;font-weight:800;white-space:nowrap}
  .sdm-stage.is-vertical .sdm-tl-date{font-size:3cqw;width:19.5cqw;text-align:right;flex:none}
  .sdm-tl-dot{width:1.05cqw;height:1.05cqw;border-radius:50%;flex:none;position:relative;z-index:2}
  .sdm-stage.is-vertical .sdm-tl-dot{width:2.6cqw;height:2.6cqw}
  .sdm-tl-copy b{display:block;font-size:1.3cqw;font-weight:750;color:#fff;line-height:1.2}
  .sdm-stage.is-vertical .sdm-tl-copy b{font-size:3.4cqw}
  .sdm-tl-copy small{display:block;font-size:1.02cqw;color:rgba(255,255,255,0.68);margin-top:0.15cqw}
  .sdm-stage.is-vertical .sdm-tl-copy small{font-size:2.5cqw}
  /* Strictly clamped 2-line captions (1 line KO top + 1 line EN bottom, dynamic shrink!) */
  .sdm-caption{position:absolute;left:3.5%;right:3.5%;bottom:4.2%;text-align:center;pointer-events:none;z-index:4}
  .sdm-stage.is-vertical .sdm-caption{bottom:7%;left:3.5%;right:3.5%}
  .sdm-cap-box{display:inline-flex;flex-direction:column;align-items:center;gap:0.2em;background:rgba(12,11,16,0.86);border:1px solid rgba(255,255,255,0.14);border-radius:1.05cqw;padding:0.75cqw 1.8cqw;max-width:96%;overflow:hidden}
  .sdm-stage.is-vertical .sdm-cap-box{border-radius:2.4cqw;padding:1.7cqw 2.8cqw;max-width:98%}
  .sdm-cap-ko{font-weight:700;line-height:1.28;color:#FFFFFF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:90cqw;font-size:min(2.3cqw,calc(86cqw / max(10,var(--ko-len,18) * 0.85)))}
  .sdm-stage.is-vertical .sdm-cap-ko{max-width:88cqw;font-size:min(3.9cqw,calc(84cqw / max(10,var(--ko-len,18) * 0.92)))}
  .sdm-cap-en{font-weight:500;line-height:1.26;color:#E2DFDB;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:90cqw;font-size:min(1.55cqw,calc(86cqw / max(14,var(--en-len,36) * 0.52)))}
  .sdm-stage.is-vertical .sdm-cap-en{max-width:88cqw;font-size:min(2.65cqw,calc(84cqw / max(14,var(--en-len,36) * 0.58)))}
  .sdm-attrib{position:absolute;right:2.5%;bottom:0.55%;font-size:0.86cqw;color:rgba(255,255,255,0.68);text-shadow:0 1px 4px rgba(0,0,0,0.85);z-index:4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:65%}
  .sdm-caption{bottom:5.8%}
  @media (max-width:640px){.sdm-caption{bottom:10.5%}.sdm-attrib{left:3%;right:3%;max-width:94%;text-align:center;font-size:8px;bottom:1%}}
  .sdm-stage.is-vertical .sdm-attrib{right:4%;left:4%;max-width:92%;text-align:center;bottom:1.25%;font-size:1.95cqw}
  `;
}

/**
 * Renders the motion-graphics overlay HTML at exact timestamp `t` (pure function of `t`).
 * Pass `inlineCard: true` when rendering a card cleanly above a YouTube iframe (zero overlay).
 */
export function renderMotionStageHtml(scenes, t, {
  aspect = '16:9',
  lang = 'en',
  cue = null,
  attribution = '',
  forceSceneIndex = -1,
  forceLocalTime = null,
  inlineCard = false,
  brandPreset = null,
} = {}) {
  const list = Array.isArray(scenes) ? scenes : [];
  const idx = forceSceneIndex >= 0 && forceSceneIndex < list.length
    ? forceSceneIndex
    : list.findIndex((s) => t >= s.start && t < s.end);
  const isVertical = aspect === '9:16';

  let scrimHtml = '';
  let cardHtml = '';
  if (idx >= 0) {
    const rawScene = list[idx];
    const presetAccent = brandPreset?.accent && HEX_COLOR_RE.test(String(brandPreset.accent)) ? brandPreset.accent : null;
    const scene = presetAccent ? { ...rawScene, accent: presetAccent } : rawScene;
    const cardStyle = brandPreset?.cardStyle === 'paper' || brandPreset?.cardStyle === 'minimal' ? brandPreset.cardStyle : 'glass';
    const fontCls = brandPreset?.font === 'system' ? ' is-font-system' : brandPreset?.font === 'serif' ? ' is-font-serif' : '';
    const dur = Math.max(2.0, scene.end - scene.start);
    const u = forceLocalTime !== null ? clamp(forceLocalTime, 0, dur) : clamp(t - scene.start, 0, dur);
    const enter = easeOutCubic(clamp(u / 0.34));
    const exitFade = 1 - easeInCubic(clamp((u - (dur - 0.3)) / 0.3));
    const alpha = Math.min(enter, exitFade);
    const ty = ((1 - enter) * -12 + (1 - exitFade) * -10).toFixed(1);
    const c = safeColor(scene.accent, idx);
    const sweepLeft = (((u * 24) % 160) - 35).toFixed(1);
    const livePulse = (0.62 + 0.38 * Math.sin(u * 4.5)).toFixed(3);
    // Localized kicker by UI lang (no slide-deck "02 / 06" counter or progress bar)
    const kicker = scene.type === 'quote' && !scene.isVerbatim
      ? getTemplateLabel('gist', lang)
      : getTemplateLabel(scene.type, lang);
    const transformCss = inlineCard ? `translateY(${ty}px)` : (isVertical ? `translateY(${ty}px)` : `translateX(-50%) translateY(${ty}px)`);

    if (!inlineCard) {
      scrimHtml = `<div class="sdm-scrim" style="opacity:${alpha.toFixed(3)}"></div>`;
    }

    cardHtml = `
      <div class="sdm-card${inlineCard ? ' is-inline' : ''} is-style-${cardStyle}${fontCls}" style="opacity:${alpha.toFixed(3)};transform:${transformCss};border-color:${c}66">
        <div class="sdm-ambient-wrap"><div class="sdm-ambient" style="left:${sweepLeft}%"></div></div>
        <div class="sdm-eyebrow"><i class="sdm-live-dot" style="background:${c};opacity:${livePulse}"></i><span>${esc(kicker)}</span></div>
        <div class="sdm-body">${renderCardBody(scene, u, dur, isVertical, lang, exitFade)}</div>
        ${scene.sourceNote ? `<div class="sdm-src">${esc(scene.sourceNote)}</div>` : ''}
      </div>`;
  }

  const koText = cue?.ko ? String(cue.ko).replace(/\s*\n\s*/g, ' ').trim() : '';
  const enText = cue?.en ? String(cue.en).replace(/\s*\n\s*/g, ' ').trim() : '';
  const capHtml = (koText || enText)
    ? `<div class="sdm-caption"><div class="sdm-cap-box">
        ${koText ? `<div class="sdm-cap-ko" style="--ko-len:${Math.max(8, koText.length)}">${esc(koText)}</div>` : ''}
        ${enText ? `<div class="sdm-cap-en" style="--en-len:${Math.max(12, enText.length)}">${esc(enText)}</div>` : ''}
      </div></div>`
    : '';

  const attrHtml = attribution ? `<div class="sdm-attrib">${esc(attribution)}</div>` : '';

  if (inlineCard) {
    return cardHtml;
  }

  return `<div class="sdm-stage${isVertical ? ' is-vertical' : ''}">${scrimHtml}${cardHtml}${capHtml}${attrHtml}</div>`;
}
