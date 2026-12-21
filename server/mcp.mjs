import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { BRAND } from './config.mjs';
import { createDb } from './db.mjs';
import { askVideoQuestion, getStudyNotes, getTranscript, processVideo, searchLibrary, summarizeVideo } from './sdk.mjs';
import { bootstrapDemoData } from './seed.mjs';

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
        name: 'subtitle_video',
        description: 'Transcribe and translate a public video/audio URL or local media file into a bilingual study document and subtitles.',
        inputSchema: {
          type: 'object',
          properties: {
            urlOrPath: { type: 'string' },
            outDir: { type: 'string' },
            targetLang: { type: 'string' },
            subtitleStyle: { type: 'string', enum: ['koen', 'ko'] },
            glossaryText: { type: 'string' },
            mock: { type: 'boolean' },
          },
          required: ['urlOrPath'],
        },
      },
      {
        name: 'get_transcript',
        description: 'Read the bilingual transcript cues or SRT/VTT/TXT for a project.',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            format: { type: 'string', enum: ['json', 'srt', 'vtt', 'txt'] },
          },
          required: ['projectId'],
        },
      },
      {
        name: 'summarize_video',
        description: 'Get the grounded 3-line summary, key points, chapters, quotes, and action items.',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            uiLang: { type: 'string', enum: ['ko', 'en'] },
          },
          required: ['projectId'],
        },
      },
      {
        name: 'get_study_notes',
        description: 'Read personal highlights, memos, and saved expressions.',
        inputSchema: {
          type: 'object',
          properties: { projectId: { type: 'string' } },
        },
      },
      {
        name: 'ask_video',
        description: 'Ask a question strictly grounded in the video transcript and return timestamped citations.',
        inputSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string' },
            question: { type: 'string' },
            uiLang: { type: 'string', enum: ['ko', 'en'] },
          },
          required: ['projectId', 'question'],
        },
      },
      {
        name: 'search_library',
        description: 'Search studied videos across transcripts, memos, and saved expressions.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args = {} } = req.params;
    try {
      let data;
      if (name === 'subtitle_video') {
        data = await processVideo({
          urlOrPath: String(args.urlOrPath || ''),
          outDir: args.outDir ? String(args.outDir) : undefined,
          targetLang: args.targetLang ? String(args.targetLang) : 'ko',
          subtitleStyle: args.subtitleStyle === 'ko' ? 'ko' : 'koen',
          glossaryText: String(args.glossaryText || ''),
          llmProvider: args.mock ? 'mock' : undefined,
          whisperProvider: args.mock ? 'mock' : undefined,
          mcpMode: true,
          db,
        });
      } else if (name === 'get_transcript') {
        data = getTranscript({ projectId: String(args.projectId || ''), format: args.format || 'json', db });
      } else if (name === 'summarize_video') {
        data = await summarizeVideo({ projectId: String(args.projectId || ''), uiLang: args.uiLang, db });
      } else if (name === 'get_study_notes') {
        data = getStudyNotes({ projectId: args.projectId ? String(args.projectId) : undefined, db });
      } else if (name === 'ask_video') {
        data = await askVideoQuestion({
          projectId: String(args.projectId || ''),
          question: String(args.question || ''),
          uiLang: args.uiLang,
          db,
        });
      } else if (name === 'search_library') {
        data = searchLibrary({ query: String(args.query || ''), db });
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
