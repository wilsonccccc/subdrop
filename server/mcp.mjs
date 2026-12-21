import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { BRAND } from './config.mjs';
import { createDb } from './db.mjs';
import { buildQuizCards, getDueReviews } from './engine/review.mjs';
import { readJsonSafe } from './security.mjs';
import {
  getStudyNotes,
  getTranscript,
  listLibrary,
  processVideo,
  saveNote,
  saveSummary,
  saveTranslation,
  searchLibrary,
} from './sdk.mjs';
import { bootstrapDemoData } from './seed.mjs';

/**
 * R9 kordoc-style MCP server: subdrop handles deterministic download, local Whisper,
 * cue validation, storage, and export. Your own Claude does ALL translation, summary, Q&A, and motion.
 */
export function createSubdropMcpServer(customDb) {
  const db = customDb || createDb();
  if (!customDb) bootstrapDemoData(db);

  const server = new Server(
    { name: BRAND.name, version: BRAND.version },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'get_video',
        description: 'Deterministically fetch a public URL or local media file and extract timed transcript cues (YouTube captions or local Whisper). Accepts any BCP-47 targetLang (e.g. ko, ja, zh-Hans, es, fr, de, vi, ar, he). No AI translation inside — call get_transcript and save_translation next.',
        inputSchema: {
          type: 'object',
          properties: {
            urlOrPath: { type: 'string' },
            outDir: { type: 'string' },
            targetLang: { type: 'string', description: 'Any BCP-47 language tag (e.g. ko, ja, es, zh-Hans, ar).' },
            sourceLang: { type: 'string' },
            rightsType: { type: 'string', enum: ['own', 'licensed', 'personal_study'] },
            mock: { type: 'boolean' },
          },
          required: ['urlOrPath'],
        },
      },
      {
        name: 'get_transcript',
        description: 'Read timed cues with stable integer IDs (0..N-1), translation coverage, or SRT/VTT/ASS/TXT.',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            format: { type: 'string', enum: ['json', 'srt', 'vtt', 'ass', 'txt'] },
          },
          required: ['projectId'],
        },
      },
      {
        name: 'save_translation',
        description: 'Save translated cue lines back into subdrop for ANY BCP-47 targetLang (ja, zh-Hans, es, vi, de, fr, ar, he, ko, en, ...). Deterministically validates every cue id and alignment count before saving and regenerating SRT/VTT/ASS.',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            targetLang: { type: 'string', description: 'Any BCP-47 language tag (e.g. ko, ja, es, zh-Hans, fr, de, vi, ar, he).' },
            allowPartial: { type: 'boolean' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'integer' },
                  text: { type: 'string' },
                },
                required: ['id', 'text'],
              },
            },
          },
          required: ['projectId', 'items'],
        },
      },
      {
        name: 'save_summary',
        description: 'Save structured, timestamp-grounded summary and chapters into subdrop in any BCP-47 language (updates summary JSON and reader outline).',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            uiLang: { type: 'string', description: 'Any BCP-47 language tag matching the summary language (e.g. ko, ja, es, ar, en).' },
            threeLines: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['text', 'start'] } },
            keyPoints: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['text', 'start'] } },
            chapters: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, summary: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['title', 'start'] } },
            quotes: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['text', 'start'] } },
            actionItems: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['text', 'start'] } },
          },
          required: ['projectId', 'threeLines'],
        },
      },
      {
        name: 'save_note',
        description: 'Save a highlight, memo, or review expression (auto-enrolled in SM-2 daily review) into a subdrop project.',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            cueIndex: { type: 'integer' },
            startSec: { type: 'number' },
            endSec: { type: 'number' },
            highlightColor: { type: 'string', enum: ['', 'yellow', 'coral', 'mint'] },
            memo: { type: 'string' },
            phraseSrc: { type: 'string' },
            phraseDst: { type: 'string' },
            sourceText: { type: 'string' },
            targetText: { type: 'string' },
          },
          required: ['projectId'],
        },
      },
      {
        name: 'list_library',
        description: 'List all saved videos with cue count, translation coverage %, rights status, and expression count.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'get_study_notes',
        description: 'Read personal highlights, memos, and saved expressions.',
        inputSchema: { type: 'object', properties: { projectId: { type: 'string' } } },
      },
      {
        name: 'search_library',
        description: 'Search studied videos across transcripts, memos, and saved expressions.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
      },
      {
        name: 'get_due_reviews',
        description: 'List saved expressions due for daily SM-2 spaced-repetition review.',
        inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
      },
      {
        name: 'quiz_video',
        description: 'Return saved expressions (or key transcript lines) to quiz the user on their latest or specified video.',
        inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, limit: { type: 'number' } } },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args = {} } = req.params;
    try {
      let data;
      if (name === 'get_video' || name === 'subtitle_video') {
        data = await processVideo({
          urlOrPath: String(args.urlOrPath || ''),
          outDir: args.outDir ? String(args.outDir) : undefined,
          targetLang: args.targetLang ? String(args.targetLang) : 'ko',
          sourceLang: args.sourceLang ? String(args.sourceLang) : 'auto',
          rightsType: args.rightsType ? String(args.rightsType) : 'personal_study',
          whisperProvider: args.mock ? 'mock' : undefined,
          mcpMode: true,
          db,
        });
      } else if (name === 'get_transcript') {
        data = getTranscript({ projectId: String(args.projectId || ''), format: args.format || 'json', targetLang: args.targetLang ? String(args.targetLang) : undefined, db });
      } else if (name === 'save_translation') {
        data = saveTranslation({
          projectId: String(args.projectId || ''),
          targetLang: args.targetLang ? String(args.targetLang) : 'ko',
          items: Array.isArray(args.items) ? args.items : [],
          allowPartial: Boolean(args.allowPartial),
          db,
        });
      } else if (name === 'save_summary') {
        data = saveSummary({
          projectId: String(args.projectId || ''),
          uiLang: args.uiLang ? String(args.uiLang) : 'ko',
          threeLines: args.threeLines,
          keyPoints: args.keyPoints,
          chapters: args.chapters,
          quotes: args.quotes,
          actionItems: args.actionItems,
          db,
        });
      } else if (name === 'save_note') {
        data = saveNote({
          projectId: String(args.projectId || ''),
          cueIndex: Number(args.cueIndex || 0),
          startSec: Number(args.startSec || 0),
          endSec: Number(args.endSec || args.startSec || 0),
          highlightColor: String(args.highlightColor || ''),
          memo: String(args.memo || ''),
          phraseSrc: String(args.phraseSrc || ''),
          phraseDst: String(args.phraseDst || ''),
          sourceText: String(args.sourceText || ''),
          targetText: String(args.targetText || ''),
          db,
        });
      } else if (name === 'list_library') {
        data = listLibrary({ db });
      } else if (name === 'get_study_notes') {
        data = getStudyNotes({ projectId: args.projectId ? String(args.projectId) : undefined, db });
      } else if (name === 'search_library') {
        data = searchLibrary({ query: String(args.query || ''), db });
      } else if (name === 'get_due_reviews') {
        data = getDueReviews(db, { limit: Number(args.limit || 20) });
      } else if (name === 'quiz_video') {
        const pid = args.projectId ? String(args.projectId) : undefined;
        const proj = pid
          ? db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(pid)
          : db.prepare(`SELECT * FROM projects WHERE deleted_at IS NULL AND status = 'completed' ORDER BY CASE WHEN last_opened_at != '' THEN last_opened_at ELSE updated_at END DESC, created_at DESC LIMIT 1`).get();
        const cues = proj ? (readJsonSafe(path.join(proj.work_dir, 'subs.json'), { cues: [] })?.cues || []) : [];
        data = buildQuizCards(db, { projectId: proj?.id, cues, limit: Number(args.limit || 6) });
      } else {
        throw new Error(`Unknown tool: ${name}`);
      }
      return { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err.message }] };
    }
  });

  return server;
}

export async function runMcpStdio() {
  const server = createSubdropMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
