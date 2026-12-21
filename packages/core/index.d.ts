export const MOTION_TEMPLATES: string[];
export const MOTION_ACCENTS: string[];
export function esc(val: unknown): string;
export function safeNum(val: unknown, fallback?: number, min?: number, max?: number): number;
export function validateMotionDoc(rawInput: unknown, opts?: { duration?: number; maxScenes?: number }): Record<string, unknown>[];
export function getMotionStageCss(): string;
export function getTemplateLabel(type: string, lang?: string): string;
export function renderMotionStageHtml(scenes: Record<string, unknown>[], t: number, opts?: Record<string, unknown>): string;
export function formatDuration(sec?: number): string;
