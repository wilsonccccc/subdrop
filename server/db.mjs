import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ensureDataDirs, getServerConfig } from './config.mjs';
import { isProcessAlive, parseSqliteUtc } from './security.mjs';

export function createDb(customDbPath) {
  const cfg = getServerConfig();
  const dbPath = customDbPath || cfg.dbPath;
  ensureDataDirs(path.dirname(dbPath));

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'youtube',
      source_kind TEXT NOT NULL DEFAULT 'video',
      source_extractor TEXT NOT NULL DEFAULT 'youtube',
      source_id TEXT NOT NULL DEFAULT '',
      duration REAL NOT NULL DEFAULT 0,
      thumbnail_url TEXT NOT NULL DEFAULT '',
      source_lang TEXT NOT NULL DEFAULT 'auto',
      target_lang TEXT NOT NULL DEFAULT 'ko',
      subtitle_style TEXT NOT NULL DEFAULT 'koen',
      rights_type TEXT NOT NULL DEFAULT 'personal_study',
      attribution TEXT NOT NULL DEFAULT '',
      glossary_text TEXT NOT NULL DEFAULT '',
      sub_source TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued',
      stage TEXT NOT NULL DEFAULT 'queued',
      pct INTEGER NOT NULL DEFAULT 0,
      done_count INTEGER NOT NULL DEFAULT 0,
      total_count INTEGER NOT NULL DEFAULT 0,
      eta_sec INTEGER,
      stage_timings_json TEXT NOT NULL DEFAULT '{}',
      error_msg TEXT NOT NULL DEFAULT '',
      work_dir TEXT NOT NULL,
      is_sample INTEGER NOT NULL DEFAULT 0,
      owner_pid INTEGER,
      study_progress_pct REAL NOT NULL DEFAULT 0,
      playback_pos REAL NOT NULL DEFAULT 0,
      last_opened_at TEXT NOT NULL DEFAULT '',
      has_local_video INTEGER NOT NULL DEFAULT 0,
      export_16x9_status TEXT NOT NULL DEFAULT 'idle',
      export_9x16_status TEXT NOT NULL DEFAULT 'idle',
      export_error TEXT NOT NULL DEFAULT '',
      burn_status TEXT NOT NULL DEFAULT 'idle',
      burn_error TEXT NOT NULL DEFAULT '',
      batch_id TEXT NOT NULL DEFAULT '',
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS study_notes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      cue_index INTEGER NOT NULL DEFAULT 0,
      start_sec REAL NOT NULL DEFAULT 0,
      end_sec REAL NOT NULL DEFAULT 0,
      highlight_color TEXT NOT NULL DEFAULT '',
      memo TEXT NOT NULL DEFAULT '',
      phrase_src TEXT NOT NULL DEFAULT '',
      phrase_dst TEXT NOT NULL DEFAULT '',
      source_text TEXT NOT NULL DEFAULT '',
      target_text TEXT NOT NULL DEFAULT '',
      sm2_ease REAL NOT NULL DEFAULT 2.5,
      sm2_interval INTEGER NOT NULL DEFAULT 0,
      sm2_reps INTEGER NOT NULL DEFAULT 0,
      sm2_due_at TEXT NOT NULL DEFAULT '',
      sm2_last_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_study_notes_project ON study_notes(project_id, start_sec);
    CREATE INDEX IF NOT EXISTS idx_projects_created ON projects(created_at DESC);
  `);

  // Lightweight idempotent column migrations for existing v2 SQLite files
  const cols = new Set(db.prepare('PRAGMA table_info(projects)').all().map((c) => c.name));
  if (!cols.has('deleted_at')) db.exec('ALTER TABLE projects ADD COLUMN deleted_at TEXT;');
  if (!cols.has('burn_status')) db.exec("ALTER TABLE projects ADD COLUMN burn_status TEXT NOT NULL DEFAULT 'idle';");
  if (!cols.has('burn_error')) db.exec("ALTER TABLE projects ADD COLUMN burn_error TEXT NOT NULL DEFAULT '';");
  if (!cols.has('batch_id')) db.exec("ALTER TABLE projects ADD COLUMN batch_id TEXT NOT NULL DEFAULT '';");

  const noteCols = new Set(db.prepare('PRAGMA table_info(study_notes)').all().map((c) => c.name));
  if (!noteCols.has('sm2_ease')) db.exec('ALTER TABLE study_notes ADD COLUMN sm2_ease REAL NOT NULL DEFAULT 2.5;');
  if (!noteCols.has('sm2_interval')) db.exec('ALTER TABLE study_notes ADD COLUMN sm2_interval INTEGER NOT NULL DEFAULT 0;');
  if (!noteCols.has('sm2_reps')) db.exec('ALTER TABLE study_notes ADD COLUMN sm2_reps INTEGER NOT NULL DEFAULT 0;');
  if (!noteCols.has('sm2_due_at')) db.exec("ALTER TABLE study_notes ADD COLUMN sm2_due_at TEXT NOT NULL DEFAULT '';");
  if (!noteCols.has('sm2_last_at')) db.exec("ALTER TABLE study_notes ADD COLUMN sm2_last_at TEXT NOT NULL DEFAULT '';");

  recoverStaleJobs(db);
  return db;
}

/**
 * Only marks queued/processing projects failed when their owner PID is dead (or missing + stale).
 * Never clobbers an active job owned by another running CLI/MCP/web process.
 */
export function recoverStaleJobs(db, staleAfterMs = 15 * 60 * 1000) {
  const rows = db.prepare(
    `SELECT id, owner_pid, updated_at FROM projects WHERE status IN ('queued', 'processing')`
  ).all();
  const now = Date.now();
  const markFailed = db.prepare(
    `UPDATE projects
     SET status = 'failed', stage = 'failed', error_msg = 'Previous process exited unexpectedly. Click Retry to resume.', owner_pid = NULL, updated_at = datetime('now')
     WHERE id = ?`
  );
  for (const row of rows) {
    const pid = row.owner_pid;
    if (pid && isProcessAlive(pid)) continue;
    if (!pid && now - parseSqliteUtc(row.updated_at) < staleAfterMs) continue;
    markFailed.run(row.id);
  }
}

export function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(db, key, value) {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(String(key), String(value ?? ''));
}

export function getSampleProjects(db) {
  return db.prepare('SELECT * FROM projects WHERE is_sample = 1').all();
}
