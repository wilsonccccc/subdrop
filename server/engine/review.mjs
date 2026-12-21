import crypto from 'node:crypto';

/**
 * Pure SM-2 spaced-repetition scheduler.
 * quality: 0 (Again), 3 (Hard), 4 (Good), 5 (Easy).
 */
export function computeSm2Next({ ease = 2.5, interval = 0, reps = 0 } = {}, quality = 4, nowDate = new Date()) {
  const q = Math.max(0, Math.min(5, Math.round(Number(quality) || 0)));
  let nextEase = Number(ease);
  if (!Number.isFinite(nextEase) || nextEase < 1.3) nextEase = 2.5;
  let nextReps = Math.max(0, Math.floor(Number(reps) || 0));
  let nextInterval = Math.max(0, Math.floor(Number(interval) || 0));

  if (q < 3) {
    nextReps = 0;
    nextInterval = 1;
  } else {
    if (nextReps === 0) nextInterval = 1;
    else if (nextReps === 1) nextInterval = 6;
    else nextInterval = Math.max(1, Math.round(nextInterval * nextEase));
    nextReps += 1;
  }

  // Standard SM-2 ease adjustment clamped to >= 1.3
  nextEase = Number(Math.max(1.3, nextEase + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2));
  const dueMs = nowDate.getTime() + nextInterval * 24 * 60 * 60 * 1000;
  const dueIso = new Date(dueMs).toISOString().replace('T', ' ').slice(0, 19);

  return { ease: nextEase, interval: nextInterval, reps: nextReps, dueAt: dueIso };
}

export function getDueReviews(db, { limit = 50 } = {}) {
  const rows = db.prepare(`
    SELECT n.*, p.title AS project_title, p.channel AS project_channel, p.source_url AS project_url
    FROM study_notes n
    JOIN projects p ON p.id = n.project_id
    WHERE p.deleted_at IS NULL
      AND trim(n.phrase_src) != ''
      AND (n.sm2_due_at = '' OR n.sm2_due_at <= datetime('now'))
    ORDER BY CASE WHEN n.sm2_due_at = '' THEN 0 ELSE 1 END ASC, n.sm2_due_at ASC, n.updated_at DESC
    LIMIT ?
  `).all(Math.max(1, Math.min(200, Number(limit) || 50)));
  const cntRow = db.prepare(`
    SELECT COUNT(*) AS cnt
    FROM study_notes n
    JOIN projects p ON p.id = n.project_id
    WHERE p.deleted_at IS NULL
      AND trim(n.phrase_src) != ''
      AND (n.sm2_due_at = '' OR n.sm2_due_at <= datetime('now'))
  `).get();
  return { dueCount: Number(cntRow?.cnt || 0), items: rows };
}

export function recordReviewResult(db, noteId, quality) {
  const row = db.prepare('SELECT * FROM study_notes WHERE id = ?').get(noteId);
  if (!row) return null;
  const next = computeSm2Next({
    ease: row.sm2_ease ?? 2.5,
    interval: row.sm2_interval ?? 0,
    reps: row.sm2_reps ?? 0,
  }, quality);
  db.prepare(`
    UPDATE study_notes
    SET sm2_ease = ?, sm2_interval = ?, sm2_reps = ?, sm2_due_at = ?, sm2_last_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(next.ease, next.interval, next.reps, next.dueAt, noteId);
  const updated = db.prepare('SELECT * FROM study_notes WHERE id = ?').get(noteId);
  return { note: updated, nextIntervalDays: next.interval, nextDueAt: next.dueAt, dueCount: getDueReviews(db).dueCount };
}

/**
 * Generates quiz flashcards from a project's saved expressions (or key transcript cues if none saved yet).
 */
export function buildQuizCards(db, { projectId, cues = [], limit = 6 } = {}) {
  const target = projectId
    ? db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(projectId)
    : db.prepare(`SELECT * FROM projects WHERE deleted_at IS NULL AND status = 'completed' ORDER BY CASE WHEN last_opened_at != '' THEN last_opened_at ELSE updated_at END DESC, created_at DESC LIMIT 1`).get();
  if (!target) return { projectId: null, projectTitle: '', cards: [] };

  const exprs = db.prepare(`
    SELECT id, phrase_src, phrase_dst, start_sec, memo
    FROM study_notes
    WHERE project_id = ? AND trim(phrase_src) != ''
    ORDER BY CASE WHEN sm2_due_at = '' OR sm2_due_at <= datetime('now') THEN 0 ELSE 1 END, start_sec ASC
    LIMIT ?
  `).all(target.id, limit);

  if (exprs.length) {
    return {
      projectId: target.id,
      projectTitle: target.title,
      source: 'saved_expressions',
      cards: exprs.map((e) => ({
        id: e.id,
        front: e.phrase_src,
        back: e.phrase_dst || e.memo || '',
        startSec: Number(e.start_sec || 0),
      })),
    };
  }

  const cueCards = (Array.isArray(cues) ? cues : [])
    .filter((c) => c?.en && c?.ko && String(c.en).trim().split(/\s+/).length >= 4)
    .slice(0, limit)
    .map((c, idx) => ({
      id: `cue_${idx}_${crypto.createHash('sha1').update(String(c.en)).digest('hex').slice(0, 6)}`,
      front: String(c.en).replace(/\n/g, ' ').trim(),
      back: String(c.ko).replace(/\n/g, ' ').trim(),
      startSec: Number(c.start || 0),
    }));

  return {
    projectId: target.id,
    projectTitle: target.title,
    source: 'transcript_cues',
    cards: cueCards,
  };
}

function normalizeWordsForDiff(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Compares a shadowing attempt (spoken transcript from local Whisper) against the original line.
 * Highlights missed/mispronounced words via LCS alignment (100% local, zero cloud calls).
 */
export function scoreShadowingAttempt(expectedText = '', spokenText = '') {
  const rawExpected = String(expectedText || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const expNorm = rawExpected.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''));
  const spkNorm = normalizeWordsForDiff(spokenText);

  const m = expNorm.length;
  const n = spkNorm.length;
  if (!m) return { scorePct: 0, matchedCount: 0, totalWords: 0, spoken: String(spokenText || '').trim(), words: [] };

  // Dynamic programming LCS table
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (expNorm[i] && expNorm[i] === spkNorm[j]) dp[i][j] = 1 + dp[i + 1][j + 1];
      else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const matched = new Array(m).fill(false);
  let i = 0;
  let j = 0;
  let matchedCount = 0;
  while (i < m && j < n) {
    if (expNorm[i] && expNorm[i] === spkNorm[j]) {
      matched[i] = true;
      matchedCount++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }

  // Punctuation-only tokens count as neutral/matched
  const words = rawExpected.map((word, idx) => ({
    word,
    matched: !expNorm[idx] ? true : matched[idx],
  }));
  const scorableTotal = Math.max(1, expNorm.filter(Boolean).length);
  const scorePct = Math.round((matchedCount / scorableTotal) * 100);

  return {
    scorePct,
    matchedCount,
    totalWords: scorableTotal,
    spoken: String(spokenText || '').trim(),
    words,
  };
}
