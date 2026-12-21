import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readJsonSafe } from '../security.mjs';
import { escHtml, formatTs } from './documents.mjs';
import { generateWithProvider, resolveEffectiveAiConfig } from './providers/index.mjs';

export const HIGHLIGHT_COLORS = ['yellow', 'coral', 'mint'];

export function buildSourceAttribution(project = {}, lang = 'ko') {
  const isEn = String(lang || 'ko').startsWith('en');
  const title = String(project.title || 'Untitled').trim();
  const channel = String(project.channel || '').trim();
  const url = String(project.source_url || '').trim();
  const rights = project.rights_type === 'licensed'
    ? (isEn ? 'Licensed / Public Domain' : '허락·공공저작물')
    : project.rights_type === 'own'
      ? (isEn ? 'Creator video' : '내 영상')
      : (isEn ? 'Personal study only' : '개인 학습용');
  const parts = [`${isEn ? 'Source' : '출처'}: ${title}`];
  if (channel) parts.push(channel);
  if (url) parts.push(url);
  parts.push(rights);
  return parts.join(' · ');
}

export function listProjectNotes(db, projectId) {
  return db.prepare(`SELECT * FROM study_notes WHERE project_id = ? ORDER BY start_sec ASC, created_at ASC`).all(projectId);
}

export function upsertStudyNote(db, {
  id,
  projectId,
  cueIndex = 0,
  startSec = 0,
  endSec = 0,
  highlightColor = '',
  memo = '',
  phraseSrc = '',
  phraseDst = '',
  sourceText = '',
  targetText = '',
}) {
  const color = HIGHLIGHT_COLORS.includes(highlightColor) ? highlightColor : '';
  const cleanMemo = String(memo || '').trim().slice(0, 2000);
  const cleanSrc = String(phraseSrc || '').trim().slice(0, 300);
  const cleanDst = String(phraseDst || '').trim().slice(0, 400);

  if (id) {
    const existing = db.prepare('SELECT * FROM study_notes WHERE id = ? AND project_id = ?').get(id, projectId);
    if (existing) {
      db.prepare(`
        UPDATE study_notes
        SET highlight_color = ?, memo = ?, phrase_src = ?, phrase_dst = ?, updated_at = datetime('now')
        WHERE id = ? AND project_id = ?
      `).run(color, cleanMemo, cleanSrc, cleanDst, id, projectId);
      return db.prepare('SELECT * FROM study_notes WHERE id = ?').get(id);
    }
  }

  if (!cleanSrc && !id) {
    const existingCue = db.prepare(
      `SELECT * FROM study_notes WHERE project_id = ? AND cue_index = ? AND phrase_src = '' LIMIT 1`
    ).get(projectId, Number(cueIndex || 0));
    if (existingCue) {
      db.prepare(`
        UPDATE study_notes
        SET highlight_color = ?, memo = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(color, cleanMemo || existingCue.memo, existingCue.id);
      return db.prepare('SELECT * FROM study_notes WHERE id = ?').get(existingCue.id);
    }
  }

  const newId = `note_${crypto.randomBytes(6).toString('hex')}`;
  db.prepare(`
    INSERT INTO study_notes (
      id, project_id, cue_index, start_sec, end_sec,
      highlight_color, memo, phrase_src, phrase_dst, source_text, target_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId, projectId, Number(cueIndex || 0), Number(startSec || 0), Number(endSec || startSec || 0),
    color, cleanMemo, cleanSrc, cleanDst, String(sourceText || '').slice(0, 500), String(targetText || '').slice(0, 500)
  );
  return db.prepare('SELECT * FROM study_notes WHERE id = ?').get(newId);
}

export function deleteStudyNote(db, projectId, noteId) {
  return db.prepare('DELETE FROM study_notes WHERE id = ? AND project_id = ?').run(noteId, projectId);
}

export function listAllExpressions(db, { q = '' } = {}) {
  const cleanQ = String(q || '').trim().toLowerCase();
  const rows = db.prepare(`
    SELECT n.*, p.title AS project_title, p.channel AS project_channel, p.source_url AS project_url
    FROM study_notes n
    JOIN projects p ON p.id = n.project_id
    WHERE p.deleted_at IS NULL AND trim(n.phrase_src) != ''
    ORDER BY n.updated_at DESC, n.start_sec ASC
  `).all();
  if (!cleanQ) return rows;
  return rows.filter((r) => `${r.phrase_src} ${r.phrase_dst} ${r.memo} ${r.project_title}`.toLowerCase().includes(cleanQ));
}

export function searchLibrary(db, { q = '', page = 1, pageSize = 50 } = {}) {
  const cleanQ = String(q || '').trim().toLowerCase();
  const projects = db.prepare(`
    SELECT * FROM projects
    WHERE deleted_at IS NULL
    ORDER BY CASE WHEN last_opened_at != '' THEN last_opened_at ELSE updated_at END DESC, created_at DESC
  `).all();

  const noteStatsStmt = db.prepare(`
    SELECT
      SUM(CASE WHEN highlight_color != '' THEN 1 ELSE 0 END) AS highlightCount,
      SUM(CASE WHEN memo != '' THEN 1 ELSE 0 END) AS memoCount,
      SUM(CASE WHEN phrase_src != '' THEN 1 ELSE 0 END) AS expressionCount
    FROM study_notes WHERE project_id = ?
  `);
  const notesStmt = db.prepare('SELECT * FROM study_notes WHERE project_id = ? ORDER BY start_sec ASC');

  const items = [];
  for (const p of projects) {
    const subs = readJsonSafe(p.work_dir ? path.join(p.work_dir, 'subs.json') : '', { cues: [] });
    const cues = Array.isArray(subs?.cues) ? subs.cues : [];
    const stats = noteStatsStmt.get(p.id) || {};
    const matches = [];

    if (cleanQ) {
      const metaHit = `${p.title} ${p.channel || ''}`.toLowerCase().includes(cleanQ);
      for (const n of notesStmt.all(p.id)) {
        if (`${n.phrase_src} ${n.phrase_dst} ${n.memo} ${n.source_text} ${n.target_text}`.toLowerCase().includes(cleanQ)) {
          matches.push({ kind: n.phrase_src ? 'expression' : 'note', start: Number(n.start_sec || 0), ko: n.phrase_dst || n.memo || n.target_text, en: n.phrase_src || n.source_text });
        }
      }
      for (const c of cues) {
        if (matches.length >= 4) break;
        if (`${c.ko || ''} ${c.en || ''}`.toLowerCase().includes(cleanQ)) {
          matches.push({ kind: 'transcript', start: Number(c.start || 0), ko: String(c.ko || '').replace(/\n/g, ' '), en: c.en || '' });
        }
      }
      if (!metaHit && !matches.length) continue;
    }

    items.push({
      id: p.id,
      title: p.title,
      channel: p.channel,
      source_url: p.source_url,
      source_kind: p.source_kind,
      source_extractor: p.source_extractor,
      duration: Number(p.duration || 0),
      thumbnail_url: p.thumbnail_url,
      rights_type: p.rights_type,
      status: p.status,
      stage: p.stage,
      pct: p.pct,
      is_sample: Boolean(p.is_sample),
      study_progress_pct: Number(p.study_progress_pct || 0),
      playback_pos: Number(p.playback_pos || 0),
      last_opened_at: p.last_opened_at || p.updated_at,
      cueCount: cues.length,
      highlightCount: Number(stats.highlightCount || 0),
      memoCount: Number(stats.memoCount || 0),
      expressionCount: Number(stats.expressionCount || 0),
      matches: matches.slice(0, 4),
    });
  }

  const pNum = Math.max(1, Number(page || 1));
  const pSize = Math.max(1, Math.min(100, Number(pageSize || 50)));
  const start = (pNum - 1) * pSize;
  return {
    total: items.length,
    page: pNum,
    pageSize: pSize,
    items: items.slice(start, start + pSize),
  };
}

const MINI_GLOSSARY = {
  moon: '달', base: '기지, 토대', reliably: '안정적으로', infrastructure: '기반 시설',
  enduring: '오래 지속되는', presence: '상주, 존재', rovers: '탐사 로버', landers: '착륙선',
  방열판: 'heat sink / radiator', 태양광: 'solar power', 궤도: 'orbit',
};

export async function lookupWordMeaning({ term = '', contextSrc = '', contextDst = '', workDir = '', providerOverride, uiLang = 'ko' } = {}) {
  const isEnUi = String(uiLang || 'ko').toLowerCase().startsWith('en');
  const clean = String(term || '').trim().replace(/^[^\p{L}\p{N}'-]+|[^\p{L}\p{N}'-]+$/gu, '');
  if (!clean) throw new Error(isEnUi ? 'Select a word to look up.' : '단어를 선택해 주세요.');

  const cachePath = workDir && fs.existsSync(workDir) ? path.join(workDir, 'word_meanings.json') : '';
  const cache = cachePath ? (readJsonSafe(cachePath, {}) || {}) : {};
  const key = `${isEnUi ? 'en' : 'ko'}:${clean.toLowerCase()}`;
  if (cache[key]) return { ...cache[key], cached: true };

  const resolved = await resolveEffectiveAiConfig({ providerOverride, task: 'qa' });
  let result = null;
  if (resolved.provider !== 'mock') {
    const prompt = isEnUi
      ? `Output one line of JSON only:
Term: "${clean}"
Context: "${String(contextSrc).slice(0, 200)}"
{"term":"${clean}","pos":"part of speech","meaning":"concise natural English meaning","note":"short tip"}`
      : `JSON 한 줄만 출력:
단어: "${clean}"
문맥: "${String(contextSrc).slice(0, 200)}"
{"term":"${clean}","pos":"품사","meaning":"문맥에 맞는 자연스러운 한국어 뜻","note":"짧은 쓰임 힌트"}`;
    try {
      const out = await generateWithProvider({ prompt, task: 'qa', providerOverride, timeoutMs: 30000 });
      const s = out.indexOf('{');
      const e = out.lastIndexOf('}');
      if (s >= 0 && e > s) {
        const parsed = JSON.parse(out.slice(s, e + 1));
        if (parsed?.meaning) {
          result = { term: clean, pos: String(parsed.pos || ''), meaning: String(parsed.meaning).trim(), note: String(parsed.note || '').trim() };
        }
      }
    } catch {
      // fallback below
    }
  }
  if (!result) {
    result = {
      term: clean,
      pos: isEnUi ? 'Term' : '표현',
      meaning: MINI_GLOSSARY[clean.toLowerCase()] || MINI_GLOSSARY[clean] || (contextDst ? String(contextDst).slice(0, 40) : clean),
      note: contextSrc ? String(contextSrc).slice(0, 70) : '',
    };
  }
  if (cachePath) {
    cache[key] = result;
    fs.writeFileSync(cachePath, JSON.stringify(cache, null, 1), 'utf8');
  }
  return { ...result, cached: false };
}

export function formatStudyNotesMarkdown({ project, notes = [], uiLang = 'ko' }) {
  const isEnUi = String(uiLang || 'ko').toLowerCase().startsWith('en');
  const attr = buildSourceAttribution(project, uiLang);
  const lines = [
    `# ${project.title || 'Notes'}`,
    '',
    `> ${attr}`,
    '',
  ];
  const exprs = notes.filter((n) => n.phrase_src?.trim());
  const hls = notes.filter((n) => n.highlight_color || n.memo?.trim());
  if (exprs.length) {
    lines.push(isEnUi ? '## Saved Expressions' : '## 저장한 표현', '');
    for (const e of exprs) lines.push(`- **[${formatTs(e.start_sec)}]** **${e.phrase_src}** — ${e.phrase_dst || e.memo}`);
    lines.push('');
  }
  lines.push(isEnUi ? '## Highlights & Memos' : '## 형광펜 · 메모', '');
  for (const n of hls) {
    lines.push(`### [${formatTs(n.start_sec)}] ${n.target_text || ''}`);
    if (n.source_text) lines.push(`> ${n.source_text}`);
    if (n.memo) lines.push(`- **${isEnUi ? 'Memo' : '메모'}**: ${n.memo}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function formatStudyNotesHtml({ project, notes = [], uiLang = 'ko' }) {
  const isEnUi = String(uiLang || 'ko').toLowerCase().startsWith('en');
  const attr = buildSourceAttribution(project, uiLang);
  const rows = notes.map((n) => `
    <div class="item">
      <span class="ts">${escHtml(formatTs(n.start_sec))}</span>
      <b>${escHtml(n.phrase_src || n.target_text || '')}</b>
      ${n.phrase_dst ? ` — ${escHtml(n.phrase_dst)}` : ''}
      ${n.source_text ? `<div class="src">${escHtml(n.source_text)}</div>` : ''}
      ${n.memo ? `<div class="memo">${escHtml(n.memo)}</div>` : ''}
    </div>`).join('');
  return `<!doctype html><html lang="${isEnUi ? 'en' : 'ko'}"><head><meta charset="utf-8"><title>${escHtml(project.title)}</title>
  <style>body{font-family:-apple-system,sans-serif;max-width:740px;margin:0 auto;padding:34px;color:#16151A}
  h1{font-size:21px;margin-bottom:6px}.meta{font-size:12px;color:#6E6A62;margin-bottom:20px}
  .item{padding:12px;border:1px solid #ECE8E0;border-radius:10px;margin-bottom:10px}.ts{font-family:monospace;font-size:11px;margin-right:8px;color:#6E6A62}
  .src{font-size:12.5px;color:#6E6A62;margin-top:4px}.memo{margin-top:6px;background:#FFF8E5;padding:6px 10px;border-radius:6px;font-size:13px}</style>
  </head><body><h1>${escHtml(project.title)}</h1><div class="meta">${escHtml(attr)}</div>${rows}</body></html>`;
}

export function formatAnkiCsv({ project, notes = [], uiLang = 'ko' }) {
  const attr = buildSourceAttribution(project, uiLang);
  const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const rows = [['Front', 'Back', 'Example_Source', 'Example_Target', 'Timestamp', 'Source'].join(',')];
  for (const n of notes) {
    const front = n.phrase_src?.trim() || n.source_text?.trim() || '';
    const back = n.phrase_dst?.trim() || n.memo?.trim() || n.target_text?.trim() || '';
    if (!front || !back) continue;
    rows.push([escCsv(front), escCsv(back), escCsv(n.source_text || ''), escCsv(n.target_text || ''), escCsv(formatTs(n.start_sec)), escCsv(attr)].join(','));
  }
  return '\uFEFF' + rows.join('\n');
}
