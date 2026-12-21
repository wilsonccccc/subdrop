export interface ProcessVideoOptions {
  urlOrPath: string;
  outDir?: string;
  targetLang?: string;
  sourceLang?: string;
  subtitleStyle?: 'koen' | 'ko';
  rightsType?: 'own' | 'licensed' | 'personal_study';
  glossaryText?: string;
  whisperProvider?: string;
}

export interface ProcessVideoResult {
  projectId: string;
  title: string;
  subSource: string;
  cuesCount: number;
  chaptersCount: number;
  stageTimings: Record<string, number>;
  writtenFiles: string[];
}

export function processVideo(options: ProcessVideoOptions): Promise<ProcessVideoResult>;
export function getTranscript(options: { projectId: string; format?: 'json' | 'srt' | 'vtt' | 'ass' | 'txt'; targetLang?: string }): unknown;
export function saveTranslation(options: { projectId: string; targetLang?: string; allowPartial?: boolean; items: { id: number; text: string }[] }): unknown;
export function saveSummary(options: { projectId: string; uiLang?: string; threeLines: unknown[]; keyPoints?: unknown[]; chapters?: unknown[]; quotes?: unknown[]; actionItems?: unknown[] }): unknown;
export function saveNote(options: { projectId: string; cueIndex?: number; startSec?: number; endSec?: number; highlightColor?: string; memo?: string; phraseSrc?: string; phraseDst?: string; sourceText?: string; targetText?: string }): unknown;
export function listLibrary(): unknown[];
export function getStudyNotes(options?: { projectId?: string }): unknown[];
export function searchLibrary(options?: { query?: string }): { total: number; items: unknown[] };
