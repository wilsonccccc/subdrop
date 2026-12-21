export {
  MOTION_ACCENTS,
  MOTION_TEMPLATES,
  esc,
  getMotionStageCss,
  getTemplateLabel,
  renderMotionStageHtml,
  safeNum,
  validateMotionDoc,
} from './src/motion-stage.mjs';

export function formatDuration(sec = 0) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
