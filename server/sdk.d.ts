export interface ProcessVideoOptions {
  urlOrPath: string;
  outDir?: string;
  targetLang?: string;
  sourceLang?: string;
  subtitleStyle?: 'koen' | 'ko';
  rightsType?: 'own' | 'licensed' | 'personal_study';
  glossaryText?: string;
  llmProvider?: string;
  whisperProvider?: string;
}

export interface ProcessVideoResult {
  projectId: string;
  title: string;
  cuesCount: number;
  chaptersCount: number;
  motionScenes: number;
  stageTimings: Record<string, number>;
  writtenFiles: string[];
}

export function processVideo(options: ProcessVideoOptions): Promise<ProcessVideoResult>;
export function getTranscript(options: { projectId: string; format?: 'json' | 'srt' | 'vtt' | 'txt' }): unknown;
export function summarizeVideo(options: { projectId: string; uiLang?: string }): Promise<unknown>;
export function getStudyNotes(options?: { projectId?: string }): unknown[];
export function searchLibrary(options?: { query?: string }): { total: number; items: unknown[] };
