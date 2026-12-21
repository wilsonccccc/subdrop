import { Check, Loader2, RotateCcw, X } from 'lucide-react';
import { Dict } from '../i18n';

interface ProgressPanelProps {
  status: string;
  stage: string;
  pct: number;
  done: number;
  total: number;
  etaSec: number | null;
  subSource: string;
  errorMsg?: string;
  dict: Dict;
  onCancel: () => void;
  onRetry: () => void;
}

const STEPS = ['meta', 'transcribe', 'translate', 'summarize', 'done'] as const;

export function ProgressPanel({
  status,
  stage,
  pct,
  done,
  total,
  etaSec,
  subSource,
  errorMsg,
  dict,
  onCancel,
  onRetry,
}: ProgressPanelProps) {
  if (status === 'completed') return null;

  const isFailed = status === 'failed' || status === 'cancelled';
  const stageIdx = STEPS.indexOf(stage as typeof STEPS[number]);

  return (
    <div className="sd-card" style={{ marginBottom: 18, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      <img
        src={isFailed ? '/brand/duo/sleep.jpg' : '/brand/duo/study.jpg'}
        alt=""
        className="duo-art"
        style={{ width: 58, height: 58, flex: 'none' }}
      />
      <div style={{ flex: 1, minWidth: 180 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 14 }}>
            {dict.progress.stages[stage as keyof typeof dict.progress.stages] || dict.progress.stages.queued}
          </strong>
          <span className="mono" style={{ fontSize: 12, color: 'var(--sub)' }}>
            {pct}%
            {total > 0 ? ` · ${done}/${total} ${dict.progress.sentences}` : ''}
            {etaSec && etaSec > 0 ? ` · ${dict.progress.etaPrefix} ${etaSec}${dict.progress.secondsSuffix}` : ''}
          </span>
        </div>

        <div style={{ height: 5, background: 'var(--muted-bg)', borderRadius: 99, overflow: 'hidden', margin: '8px 0' }}>
          <div style={{ width: `${Math.max(4, Math.min(100, pct))}%`, height: '100%', background: isFailed ? 'var(--bad)' : 'var(--accent)', transition: 'width 240ms ease' }} />
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--sub)' }}>
          {STEPS.map((st, idx) => {
            const finished = stage === 'done' || (stageIdx > idx);
            const current = !isFailed && stageIdx === idx;
            return (
              <span key={st} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: current ? 'var(--ink)' : finished ? 'var(--ok)' : 'var(--faint)', fontWeight: current ? 650 : 400 }}>
                {finished ? <Check size={12} /> : current ? <Loader2 size={12} className="animate-spin" /> : null}
                {dict.progress.stages[st]}
              </span>
            );
          })}
          {subSource && (
            <span style={{ marginLeft: 'auto', color: 'var(--faint)' }}>
              {subSource === 'youtube' ? dict.progress.sourceCaptions : dict.progress.sourceWhisper}
            </span>
          )}
        </div>

        {errorMsg && (
          <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--bad)' }}>{errorMsg}</div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6 }}>
        {isFailed ? (
          <button type="button" className="sd-btn primary" onClick={onRetry}>
            <RotateCcw size={13} /> {dict.progress.retry}
          </button>
        ) : (
          <button type="button" className="sd-btn" onClick={onCancel}>
            <X size={13} /> {dict.progress.cancel}
          </button>
        )}
      </div>
    </div>
  );
}
