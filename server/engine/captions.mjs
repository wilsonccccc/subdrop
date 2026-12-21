import fs from 'node:fs';
import path from 'node:path';

const PREFERRED_REGIONS = {
  en: ['en', 'en-orig', 'en-US', 'en-GB', 'en-CA', 'en-AU'],
  ko: ['ko', 'ko-orig', 'ko-KR'],
  ja: ['ja', 'ja-orig', 'ja-JP'],
  zh: ['zh-Hans', 'zh-CN', 'zh', 'zh-Hant', 'zh-TW', 'zh-orig'],
  es: ['es', 'es-orig', 'es-ES', 'es-419'],
  fr: ['fr', 'fr-orig', 'fr-FR'],
  de: ['de', 'de-orig', 'de-DE'],
  pt: ['pt', 'pt-orig', 'pt-BR', 'pt-PT'],
  vi: ['vi', 'vi-orig', 'vi-VN'],
  id: ['id', 'id-orig', 'id-ID'],
};

const TRANSLATED_HOP_KEY_RE = /^(?:en|ko|ja|zh)-(?:en|ko|ja|zh|es|fr|de|pt|hi|ar|ru|vi|id)$/i;

function normalizeSubLang(code = '') {
  const raw = String(code || '').trim().toLowerCase().split(/[-_]/)[0];
  if (!raw || ['auto', 'und', 'zxx'].includes(raw)) return '';
  return raw;
}

function findMatchingTrackKey(dict, targetLang, preferOrig = false) {
  if (!dict || typeof dict !== 'object') return '';
  const keys = Object.keys(dict);
  if (!keys.length) return '';

  const baseCandidates = PREFERRED_REGIONS[targetLang] || [targetLang, `${targetLang}-orig`];
  const origKey = `${targetLang}-orig`;
  const exactCandidates = preferOrig
    ? [origKey, ...baseCandidates.filter((c) => c.toLowerCase() !== origKey.toLowerCase())]
    : baseCandidates;
  for (const cand of exactCandidates) {
    const hit = keys.find((k) => k.toLowerCase() === cand.toLowerCase());
    if (hit && Array.isArray(dict[hit]) && dict[hit].length) return hit;
  }

  for (const k of keys) {
    const low = k.toLowerCase();
    if (low === targetLang || (low.startsWith(`${targetLang}-`) && !TRANSLATED_HOP_KEY_RE.test(low))) {
      if (Array.isArray(dict[k]) && dict[k].length) return k;
    }
  }
  return '';
}

export function pickBestSubtitleTrack(info = {}, preferredLang = 'auto') {
  const manual = info?.subtitles && typeof info.subtitles === 'object' ? info.subtitles : {};
  const auto = info?.automatic_captions && typeof info.automatic_captions === 'object' ? info.automatic_captions : {};

  const reqLang = normalizeSubLang(preferredLang);
  const videoLang = normalizeSubLang(info?.language);
  const order = [];
  if (reqLang) order.push(reqLang);
  if (videoLang && !order.includes(videoLang)) order.push(videoLang);
  if (!order.includes('en')) order.push('en');

  const extractFormats = (formats = []) => {
    const list = Array.isArray(formats) ? formats : [];
    const json3 = list.find((f) => f.ext === 'json3' && f.url);
    const vtt = list.find((f) => f.ext === 'vtt' && f.url);
    return { json3Url: json3?.url || '', vttUrl: vtt?.url || '' };
  };

  for (const langCode of order) {
    const mKey = findMatchingTrackKey(manual, langCode, false);
    if (mKey) {
      return { key: mKey, lang: langCode, isManual: true, isAuto: false, ...extractFormats(manual[mKey]) };
    }
  }

  for (const langCode of order) {
    const aKey = findMatchingTrackKey(auto, langCode, true);
    if (aKey) {
      return { key: aKey, lang: langCode, isManual: false, isAuto: true, ...extractFormats(auto[aKey]) };
    }
  }

  return null;
}

function cleanCaptionPiece(raw = '') {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s*>>\s*/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPureStageNoise(text = '') {
  return /^\[(?:music|applause|laughter|cheering|silence|음성|음악|박수)\]$/i.test(text.trim());
}

function isAbbrevEnding(word = '') {
  return /^(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K)\.$/i.test(word.trim());
}

function groupWordsIntoSentences(rawWords = [], lang = 'en') {
  if (!rawWords.length) return [];
  const words = [];
  let prevStart = -1;
  for (const item of rawWords) {
    const txt = String(item.word || '').trim();
    if (!txt || isPureStageNoise(txt)) continue;
    let s = Math.max(0, Number(item.start || 0));
    if (s <= prevStart && words.length) {
      const prev = words[words.length - 1];
      if (Math.abs(s - prev.start) < 0.08 && prev.word.toLowerCase() === txt.toLowerCase()) continue;
      s = Number((prevStart + 0.02).toFixed(2));
    }
    const e = Math.max(Number((s + 0.08).toFixed(2)), Number(item.end || s + 0.3));
    prevStart = s;
    words.push({
      word: txt,
      start: Number(s.toFixed(2)),
      end: Number(e.toFixed(2)),
      speakerChange: Boolean(item.speakerChange),
    });
  }

  for (let i = 0; i < words.length - 1; i++) {
    const nextStart = words[i + 1].start;
    if (words[i].end > nextStart && nextStart > words[i].start) {
      words[i].end = Number(nextStart.toFixed(2));
    }
  }

  const out = [];
  let buf = [];
  const flush = () => {
    if (!buf.length) return;
    const text = buf.map((x) => x.word).join(' ').replace(/\s+([.,!?;:])/g, '$1').trim();
    if (!text) {
      buf = [];
      return;
    }
    const wArr = buf.map((x) => [x.word, x.start, x.end]);
    const start = wArr[0][1];
    const end = Math.max(start + 0.25, wArr[wArr.length - 1][2]);
    out.push({ start, end: Number(end.toFixed(2)), text, en: text, lang: lang || 'en', w: wArr });
    buf = [];
  };

  for (let i = 0; i < words.length; i++) {
    const cur = words[i];
    const next = words[i + 1] || null;
    if (cur.speakerChange && buf.length >= 3) flush();
    buf.push(cur);

    const span = cur.end - buf[0].start;
    const gapToNext = next ? next.start - cur.end : 99;
    const endsPunct = /[.?!。？！]["'”’)\]]*$/.test(cur.word) && !isAbbrevEnding(cur.word);
    const endsComma = /[,;:]["'”’)\]]*$/.test(cur.word);

    if (endsPunct && buf.length >= 2) flush();
    else if (gapToNext >= 1.1 && buf.length >= 4) flush();
    else if ((buf.length >= 16 || span >= 9.5) && endsComma) flush();
    else if (buf.length >= 22 || span >= 12) flush();
  }
  flush();
  return out;
}

export function parseYoutubeJson3ToSentences(json3Input, lang = 'en') {
  const data = typeof json3Input === 'string' ? JSON.parse(json3Input) : json3Input;
  const events = Array.isArray(data?.events) ? data.events : [];
  if (!events.length) return [];

  const wordTokens = [];
  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei];
    const segs = Array.isArray(ev?.segs) ? ev.segs : [];
    if (!segs.length) continue;
    const fullLine = segs.map((s) => String(s?.utf8 || '')).join('');
    if (!cleanCaptionPiece(fullLine)) continue;

    const evStartMs = Number(ev.tStartMs || 0);
    const nextEvStartMs = ei + 1 < events.length ? Number(events[ei + 1]?.tStartMs || evStartMs + 3000) : evStartMs + 3000;
    const rawDurMs = Number(ev.dDurationMs || Math.max(800, nextEvStartMs - evStartMs));
    const cappedEvEndMs = Math.min(evStartMs + rawDurMs, Math.max(evStartMs + 200, nextEvStartMs + 400));
    const hasOffsets = segs.some((s) => Number.isFinite(Number(s?.tOffsetMs)) && Number(s.tOffsetMs) > 0);

    if (hasOffsets) {
      for (let si = 0; si < segs.length; si++) {
        const seg = segs[si];
        const rawSegText = String(seg?.utf8 || '');
        const hasSpeaker = /^\s*>>/.test(rawSegText) || Boolean(seg?.isSpeakerChange);
        const piece = cleanCaptionPiece(rawSegText);
        if (!piece) continue;
        const segOffsetMs = Number(seg?.tOffsetMs || 0);
        const nextSegOffsetMs = si + 1 < segs.length && segs[si + 1]?.tOffsetMs != null
          ? Number(segs[si + 1].tOffsetMs)
          : Math.max(segOffsetMs + 350, cappedEvEndMs - evStartMs);
        const t0 = (evStartMs + segOffsetMs) / 1000;
        const t1 = Math.max(t0 + 0.12, (evStartMs + nextSegOffsetMs) / 1000);
        const pieces = piece.split(/\s+/).filter(Boolean);
        const dt = (t1 - t0) / Math.max(1, pieces.length);
        pieces.forEach((wTok, wi) => {
          wordTokens.push({ word: wTok, start: t0 + wi * dt, end: t0 + (wi + 1) * dt, speakerChange: hasSpeaker && wi === 0 });
        });
      }
    } else {
      const hasSpeaker = /^\s*>>/.test(fullLine);
      const clean = cleanCaptionPiece(fullLine);
      if (!clean) continue;
      const pieces = clean.split(/\s+/).filter(Boolean);
      const t0 = evStartMs / 1000;
      const t1 = Math.max(t0 + 0.35, cappedEvEndMs / 1000);
      const dt = (t1 - t0) / Math.max(1, pieces.length);
      pieces.forEach((wTok, wi) => {
        wordTokens.push({ word: wTok, start: t0 + wi * dt, end: t0 + (wi + 1) * dt, speakerChange: hasSpeaker && wi === 0 });
      });
    }
  }
  return groupWordsIntoSentences(wordTokens, lang);
}

function parseVttTime(tsStr = '') {
  const m = String(tsStr || '').trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)/);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export function parseVttToSentences(vttText = '', lang = 'en') {
  const blocks = String(vttText || '').split(/\r?\n\s*\r?\n/);
  const wordTokens = [];
  let prevLineNorm = '';

  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tsIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsIdx < 0) continue;
    const [rawStart, rawEnd] = lines[tsIdx].split('-->').map((s) => s.trim().split(/\s+/)[0]);
    const start = parseVttTime(rawStart);
    const end = Math.max(start + 0.2, parseVttTime(rawEnd));
    const text = cleanCaptionPiece(lines.slice(tsIdx + 1).join(' '));
    if (!text) continue;

    const norm = text.toLowerCase();
    let usable = text;
    if (prevLineNorm && norm.startsWith(prevLineNorm) && norm.length > prevLineNorm.length) {
      usable = text.slice(prevLineNorm.length).trim();
    } else if (norm === prevLineNorm) {
      continue;
    }
    prevLineNorm = norm;
    if (!usable) continue;

    const pieces = usable.split(/\s+/).filter(Boolean);
    const dt = (end - start) / Math.max(1, pieces.length);
    pieces.forEach((wTok, wi) => {
      wordTokens.push({ word: wTok, start: start + wi * dt, end: start + (wi + 1) * dt, speakerChange: false });
    });
  }
  return groupWordsIntoSentences(wordTokens, lang);
}

export async function fetchYoutubeCaptionsFast({
  url,
  info,
  workDir,
  sourceLang = 'auto',
  signal,
  execCmd,
  ytdlpBin = 'yt-dlp',
  ytdlpArgsFn = (a) => a,
  fetchFn = globalThis.fetch,
}) {
  const track = pickBestSubtitleTrack(info, sourceLang);
  if (!track) return null;

  if (fetchFn && (track.json3Url || track.vttUrl)) {
    const targetUrl = track.json3Url || track.vttUrl;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    const onAbort = () => ac.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetchFn(targetUrl, { signal: ac.signal });
      if (res.ok) {
        const body = await res.text();
        const sents = track.json3Url
          ? parseYoutubeJson3ToSentences(body, track.lang)
          : parseVttToSentences(body, track.lang);
        if (sents.length >= 2) {
          return { sentences: sents, source: 'youtube', trackKey: track.key, isAuto: track.isAuto, lang: track.lang };
        }
      }
    } catch {
      // fall through to single-track yt-dlp
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  if (execCmd && workDir) {
    const subFlag = track.isManual ? '--write-subs' : '--write-auto-subs';
    try {
      await execCmd(
        ytdlpBin,
        ytdlpArgsFn([
          '--no-playlist',
          '--skip-download',
          subFlag,
          '--sub-langs',
          track.key,
          '--sub-format',
          'json3/vtt',
          '-o',
          'sub.%(ext)s',
          '--',
          url,
        ]),
        { cwd: workDir, signal }
      );
    } catch {
      // check whether file landed
    }

    const files = fs.existsSync(workDir) ? fs.readdirSync(workDir) : [];
    const json3File = files.find((f) => /^sub\..*\.json3$/i.test(f));
    const vttFile = files.find((f) => /^sub\..*\.vtt$/i.test(f));
    try {
      if (json3File) {
        const sents = parseYoutubeJson3ToSentences(fs.readFileSync(path.join(workDir, json3File), 'utf8'), track.lang);
        if (sents.length >= 2) {
          return { sentences: sents, source: 'youtube', trackKey: track.key, isAuto: track.isAuto, lang: track.lang };
        }
      }
      if (vttFile) {
        const sents = parseVttToSentences(fs.readFileSync(path.join(workDir, vttFile), 'utf8'), track.lang);
        if (sents.length >= 2) {
          return { sentences: sents, source: 'youtube', trackKey: track.key, isAuto: track.isAuto, lang: track.lang };
        }
      }
    } finally {
      for (const f of files) {
        if (/^sub\..*\.(json3|vtt)$/i.test(f)) {
          try { fs.unlinkSync(path.join(workDir, f)); } catch {}
        }
      }
    }
  }
  return null;
}
