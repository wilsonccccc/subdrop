import { useRef, useState } from 'react';
import { Mic, Repeat, Square } from 'lucide-react';
import { Dict } from '../i18n';
import { getSessionToken, isStaticDemoMode } from '../lib/api';
import { CueItem } from './VideoStage';

interface ShadowResult {
  scorePct: number;
  spoken: string;
  words: { word: string; matched: boolean }[];
}

interface ShadowingPanelProps {
  projectId: string;
  cue: CueItem | null;
  loopEnabled: boolean;
  rate: number;
  dict: Dict;
  onToggleLoop: () => void;
  onSetRate: (r: number) => void;
  onToast: (msg: string) => void;
}

export function ShadowingPanel({
  projectId,
  cue,
  loopEnabled,
  rate,
  dict,
  onToggleLoop,
  onSetRate,
  onToast,
}: ShadowingPanelProps) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ShadowResult | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const startRec = async () => {
    if (!cue || isStaticDemoMode()) return;
    setResult(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setBusy(true);
        try {
          const fd = new FormData();
          fd.append('audio', blob, 'shadow.webm');
          fd.append('expectedText', (cue.en || '').replace(/\n/g, ' ').trim());
          const res = await fetch(`/api/projects/${projectId}/shadowing/check`, {
            method: 'POST',
            headers: { 'X-Subdrop-Token': getSessionToken() },
            body: fd,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error || 'Shadowing check failed.');
          setResult(data as ShadowResult);
        } catch (err) {
          onToast(err instanceof Error ? err.message : 'Check failed.');
        } finally {
          setBusy(false);
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      onToast(dict.shadow.noMic);
    }
  };

  const stopRec = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" className={`sd-chip${open ? ' on' : ''}`} onClick={() => setOpen((v) => !v)} data-testid="shadow-toggle">
        <Mic size={12} /> {dict.shadow.toggle}
      </button>

      {open && (
        <div className="sd-card" style={{ marginTop: 8, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>{dict.shadow.heading}</div>
          <div style={{ fontSize: 11.5, color: 'var(--sub)' }}>{dict.shadow.privacy}</div>

          {!cue ? (
            <div style={{ fontSize: 12, color: 'var(--faint)' }}>{dict.shadow.noCue}</div>
          ) : (
            <>
              <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.45, color: 'var(--ink)' }}>
                {result
                  ? result.words.map((w, i) => (
                      <span
                        key={i}
                        style={{
                          marginRight: 5,
                          textDecoration: w.matched ? 'none' : 'underline wavy var(--accent)',
                          color: w.matched ? 'var(--ink)' : 'var(--accent)',
                          fontWeight: w.matched ? 600 : 800,
                        }}
                      >
                        {w.word}
                      </span>
                    ))
                  : (cue.en || '').replace(/\n/g, ' ')}
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className={`sd-chip${loopEnabled ? ' on' : ''}`} onClick={onToggleLoop}>
                  <Repeat size={12} /> {dict.shadow.loopCue}
                </button>
                <button type="button" className={`sd-chip mono${rate === 0.75 ? ' on' : ''}`} onClick={() => onSetRate(0.75)}>
                  0.75×
                </button>
                <button type="button" className={`sd-chip mono${rate === 1 ? ' on' : ''}`} onClick={() => onSetRate(1)}>
                  1×
                </button>
                {!recording ? (
                  <button
                    type="button"
                    className="sd-btn accent"
                    style={{ padding: '5px 12px', fontSize: 12 }}
                    disabled={busy || isStaticDemoMode()}
                    onClick={() => void startRec()}
                  >
                    <Mic size={12} /> {busy ? dict.shadow.checking : dict.shadow.record}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="sd-btn primary"
                    style={{ padding: '5px 12px', fontSize: 12 }}
                    onClick={stopRec}
                  >
                    <Square size={12} /> {dict.shadow.stopCheck}
                  </button>
                )}
                {result && (
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: result.scorePct >= 80 ? '#0D9488' : 'var(--accent)', marginLeft: 'auto' }}>
                    {dict.shadow.scoreLabel} {result.scorePct}%
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
