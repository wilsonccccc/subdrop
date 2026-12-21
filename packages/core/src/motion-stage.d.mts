export const MOTION_TEMPLATES: readonly string[];
export const MOTION_ACCENTS: readonly string[];
export function esc(val: unknown): string;
export function safeNum(val: unknown, fallback?: number, min?: number, max?: number): number;
export function getTemplateLabel(type: string, lang?: string): string;
export function validateMotionDoc(rawInput: unknown, opts?: { duration?: number; maxScenes?: number }): Record<string, unknown>[];
export function getMotionStageCss(): string;
export function renderMotionStageHtml(
  scenes: unknown[],
  t: number,
  opts?: {
    aspect?: '16:9' | '9:16';
    lang?: string;
    cue?: { ko?: string; en?: string } | null;
    attribution?: string;
    forceSceneIndex?: number;
    forceLocalTime?: number | null;
    inlineCard?: boolean;
    brandPreset?: { font?: 'pretendard' | 'system' | 'serif'; accent?: string; cardStyle?: 'glass' | 'paper' | 'minimal' } | null;
  }
): string;
