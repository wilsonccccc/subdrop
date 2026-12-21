import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Download, Lock, Music, Subtitles } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch, downloadWithToken, getSessionToken, isStaticDemoMode } from '../lib/api';
import { formatDuration, TARGET_LANG_OPTIONS } from '../lib/format';
import { CueItem, VideoStage, VideoStageHandle } from '../components/VideoStage';
import { ShadowingPanel } from '../components/ShadowingPanel';
import { ParagraphDoc, StudyNoteItem, StudyTranscript } from '../components/StudyTranscript';
import { StudySummary, SummaryDoc } from '../components/StudySummary';
import { StudyNotes } from '../components/StudyNotes';
import { ProgressPanel } from '../components/ProgressPanel';

interface ProjectMeta {
  id: string;
  title: string;
  channel: string;
  source_url: string;
  source_kind: string;
  duration: number;
  rights_type: string;
  target_lang?: string;
  attribution: string;
  sub_source: string;
  status: string;
  stage: string;
  pct: number;
  done_count: number;
  total_count: number;
  eta_sec: number | null;
  error_msg: string;
  has_local_video: number;
  burn_status?: string;
  hasBurnMp4?: boolean;
  hasSummary?: boolean;
  coverage?: { total: number; translated: number; missingIds: number[]; pct: number };
}

interface ProjectBundle {
  project: ProjectMeta;
  cues: CueItem[];
  readerDoc: { chapters: { no: number; title: string; start: number; end: number; note?: string }[]; paragraphs: ParagraphDoc[] };
  notes: StudyNoteItem[];
}

interface StudyPageProps {
  dict: Dict;
  lang: UiLang;
  onToast: (msg: string) => void;
}

export function StudyPage({ dict, lang, onToast }: StudyPageProps) {
  const { id } = useParams();
  const projectId = id || 'nasa-moon-base';
  const stageRef = useRef<VideoStageHandle>(null);

  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [summary3, setSummary3] = useState<{ text: string; start: number }[]>([]);
  const [tab, setTab] = useState<'read' | 'summary' | 'notes'>('read');
  const [displayMode, setDisplayMode] = useState<'both' | 'ko' | 'en'>('both');
  const [promptTargetLang, setPromptTargetLang] = useState<string>(lang === 'ko' ? 'ko' : 'en');
  const [currentTime, setCurrentTime] = useState(0);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopRange, setLoopRange] = useState<[number, number] | null>(null);
  const [rate, setRate] = useState(1);
  const [dueCount, setDueCount] = useState(0);
  const [burnBusy, setBurnBusy] = useState(false);
  const [showDoneToast, setShowDoneToast] = useState(false);
  const [errorText, setErrorText] = useState('');

  useEffect(() => {
    if (isStaticDemoMode()) return;
    void apiFetch<{ dueCount: number }>('/api/library/review/due?limit=1')
      .then((d) => setDueCount(Number(d?.dueCount || 0)))
      .catch(() => {});
  }, [projectId, bundle?.notes?.length]);

  const loadBundle = async () => {
    try {
      const data = await apiFetch<ProjectBundle>(`/api/projects/${projectId}?lang=${lang}`);
      setBundle(data);
      if (data?.project?.target_lang) setPromptTargetLang(data.project.target_lang);
      setErrorText('');
      const sum = await apiFetch<{ summary: SummaryDoc | null }>(`/api/projects/${projectId}/summary?lang=${lang}`).catch(() => null);
      if (sum?.summary?.threeLines) {
        setSummary3(sum.summary.threeLines.map((x) => ({ text: x.text || '', start: Number(x.start || 0) })));
      } else {
        setSummary3([]);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Failed to load project.');
    }
  };

  useEffect(() => {
    setBundle(null);
    void loadBundle();
  }, [projectId, lang]);

  useEffect(() => {
    if (isStaticDemoMode()) return;
    const tok = getSessionToken();
    const es = new EventSource(`/api/projects/${projectId}/events?token=${encodeURIComponent(tok)}`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'burn') {
          if (msg.stage === 'done') {
            onToast(dict.exports.burnDone);
            void loadBundle();
          }
          return;
        }
        setBundle((prev) => {
          if (!prev) return prev;
          const wasActive = prev.project.status !== 'completed';
          if (wasActive && msg.status === 'completed') {
            setShowDoneToast(true);
            window.setTimeout(() => setShowDoneToast(false), 4500);
            void loadBundle();
          }
          return {
            ...prev,
            project: {
              ...prev.project,
              status: msg.status ?? prev.project.status,
              stage: msg.stage ?? prev.project.stage,
              pct: msg.pct ?? prev.project.pct,
              done_count: msg.done ?? prev.project.done_count,
              total_count: msg.total ?? prev.project.total_count,
              eta_sec: msg.etaSec ?? prev.project.eta_sec,
              sub_source: msg.subSource ?? prev.project.sub_source,
              error_msg: msg.error ?? prev.project.error_msg,
              title: msg.title || prev.project.title,
              duration: msg.duration || prev.project.duration,
            },
          };
        });
      } catch {}
    };
    return () => es.close();
  }, [projectId]);

  const cues = bundle?.cues || [];
  const activeCueIdx = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < cues.length; i++) {
      if (currentTime >= cues[i].start && currentTime < cues[i].end) {
        idx = i;
        break;
      }
      if (currentTime >= cues[i].start) idx = i;
    }
    return idx;
  }, [cues, currentTime]);

  const currentCue = activeCueIdx >= 0 ? cues[activeCueIdx] : null;

  useEffect(() => {
    if (!loopEnabled || !loopRange) return;
    if (currentTime >= loopRange[1]) {
      stageRef.current?.seekTo(loopRange[0]);
    }
  }, [currentTime, loopEnabled, loopRange]);

  const chapters = bundle?.readerDoc?.chapters || [];
  const activeChapterNo = useMemo(() => {
    let cur = chapters[0]?.no || 1;
    for (const ch of chapters) {
      if (currentTime >= ch.start - 0.5) cur = ch.no;
    }
    return cur;
  }, [chapters, currentTime]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); stageRef.current?.togglePlay(); }
      else if (e.key === 'ArrowLeft' && activeCueIdx > 0) stageRef.current?.seekTo(cues[activeCueIdx - 1].start);
      else if (e.key === 'ArrowRight' && activeCueIdx + 1 < cues.length) stageRef.current?.seekTo(cues[activeCueIdx + 1].start);
      else if (e.key.toLowerCase() === 'r' && currentCue) {
        setLoopRange([currentCue.start, currentCue.end]);
        setLoopEnabled((v) => !v);
      } else if (e.key.toLowerCase() === 's') {
        const next = rate === 1 ? 0.75 : rate === 0.75 ? 1.25 : 1;
        setRate(next);
      } else if (e.key.toLowerCase() === 'v') {
        stageRef.current?.toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeCueIdx, cues, currentCue, rate]);

  if (errorText) {
    return (
      <div style={{ maxWidth: 520, margin: '80px auto', textAlign: 'center', padding: 20 }}>
        <img src="/brand/duo/sleep.jpg" alt="" className="duo-art" style={{ width: 140, height: 140, margin: '0 auto 12px', display: 'block' }} />
        <p style={{ color: 'var(--bad)' }}>{errorText}</p>
      </div>
    );
  }

  if (!bundle) {
    return <div style={{ maxWidth: 720, margin: '64px auto', textAlign: 'center', color: 'var(--sub)' }}>...</div>;
  }

  const p = bundle.project;
  const canExport = p.rights_type !== 'personal_study' && !isStaticDemoMode();
  const needsClaude = p.status === 'completed' && ((p.coverage && p.coverage.pct < 100) || p.hasSummary === false);
  const chosenTarget = (promptTargetLang || p.target_lang || (lang === 'ko' ? 'ko' : 'en')).trim();
  const claudePrompt = dict.claude.translatePrompt
    .replace('{id}', p.id)
    .replace('{lang}', chosenTarget);

  const handleCopyPrompt = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      onToast(dict.claude.copied);
    } catch {
      onToast(txt);
    }
  };

  const handleBurn = async () => {
    if (!canExport) return;
    setBurnBusy(true);
    try {
      await apiFetch(`/api/projects/${p.id}/burn`, { method: 'POST', body: JSON.stringify({ aspect: '16:9', lang }) });
      onToast(dict.exports.exporting);
      void loadBundle();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Burn failed.');
    } finally {
      setBurnBusy(false);
    }
  };

  return (
    <div className="sd-study-grid">
      <aside className="sd-left">
        <div style={{ fontSize: 12.5, color: 'var(--sub)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <strong style={{ color: 'var(--ink)' }}>{p.channel}</strong>
          <span>·</span>
          <span className="mono">{formatDuration(p.duration)}</span>
          <span>·</span>
          <span style={{ fontSize: 11.5 }}>{dict.rights[p.rights_type as keyof typeof dict.rights] || p.rights_type}</span>
          {dueCount > 0 && (
            <Link
              to="/library?tab=review"
              data-testid="review-due-pill"
              style={{
                marginLeft: 'auto',
                fontSize: 11.5,
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: 99,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                textDecoration: 'none',
                border: '1px solid rgba(255,90,54,0.28)',
              }}
            >
              {lang === 'ko' ? `${dict.library.reviewTab} ${dueCount}${dict.library.reviewDueBanner}` : `${dueCount} ${dict.library.reviewDueBanner}`}
            </Link>
          )}
        </div>
        <h1 className="sd-title">{p.title}</h1>

        <VideoStage
          ref={stageRef}
          projectId={p.id}
          sourceUrl={p.source_url}
          sourceKind={p.source_kind}
          hasLocalVideo={Boolean(p.has_local_video)}
          duration={p.duration}
          currentTime={currentTime}
          currentCue={currentCue}
          activeChapterNo={activeChapterNo}
          chapters={chapters}
          loopEnabled={loopEnabled}
          rate={rate}
          displayMode={displayMode}
          targetLang={p.target_lang}
          dict={dict}
          onTimeUpdate={setCurrentTime}
          onPlayStateChange={() => {}}
          onToggleLoop={() => {
            if (currentCue) setLoopRange([currentCue.start, currentCue.end]);
            setLoopEnabled((v) => !v);
          }}
          onCycleRate={() => setRate((r) => (r === 1 ? 0.75 : r === 0.75 ? 1.25 : 1))}
          onSeekChapter={(sec) => stageRef.current?.seekTo(sec)}
        />

        <ShadowingPanel
          projectId={p.id}
          cue={currentCue}
          loopEnabled={loopEnabled}
          rate={rate}
          dict={dict}
          onToggleLoop={() => {
            if (currentCue) setLoopRange([currentCue.start, currentCue.end]);
            setLoopEnabled((v) => !v);
          }}
          onSetRate={setRate}
          onToast={onToast}
        />

        {/* Compact deterministic exports strip (SRT / VTT / ASS / rights-gated Burn MP4 & MP3) */}
        <div className="sd-card" style={{ marginTop: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="sd-chip" disabled={isStaticDemoMode()} onClick={() => void downloadWithToken(`/api/projects/${p.id}/export/srt?lang=${lang}`, `${p.id}.srt`)}>
              <Subtitles size={12} /> SRT
            </button>
            <button type="button" className="sd-chip" disabled={isStaticDemoMode()} onClick={() => void downloadWithToken(`/api/projects/${p.id}/export/vtt?lang=${lang}`, `${p.id}.vtt`)}>
              <Subtitles size={12} /> VTT
            </button>
            <button type="button" className="sd-chip" disabled={isStaticDemoMode()} onClick={() => void downloadWithToken(`/api/projects/${p.id}/export/ass?lang=${lang}`, `${p.id}.ass`)}>
              <Subtitles size={12} /> ASS
            </button>
            <button type="button" className="sd-chip" disabled={!canExport || burnBusy || p.burn_status === 'processing'} onClick={() => void handleBurn()}>
              {p.rights_type === 'personal_study' && <Lock size={11} />} {p.burn_status === 'processing' ? dict.exports.exporting : dict.exports.burnBtn}
            </button>
            {canExport && p.hasBurnMp4 && (
              <button type="button" className="sd-chip" onClick={() => void downloadWithToken(`/api/projects/${p.id}/burn/download`, `${p.id}-subtitled.mp4`)}>
                <Download size={12} /> {dict.exports.burnDownload}
              </button>
            )}
            <button type="button" className="sd-chip" disabled={!canExport || !p.has_local_video} onClick={() => void downloadWithToken(`/api/projects/${p.id}/export/audio?lang=${lang}`, `${p.id}.mp3`)}>
              <Music size={12} /> MP3
            </button>
          </div>
        </div>
      </aside>

      <main style={{ minWidth: 0 }}>
        <ProgressPanel
          status={p.status}
          stage={p.stage}
          pct={p.pct}
          done={p.done_count}
          total={p.total_count}
          etaSec={p.eta_sec}
          subSource={p.sub_source}
          errorMsg={p.error_msg}
          dict={dict}
          onCancel={() => void apiFetch(`/api/projects/${p.id}/cancel`, { method: 'POST' }).then(loadBundle)}
          onRetry={() => void apiFetch(`/api/projects/${p.id}/retry`, { method: 'POST' }).then(loadBundle)}
        />

        {needsClaude && !isStaticDemoMode() && (
          <div className="sd-card" data-testid="claude-prompt-banner" style={{ marginBottom: 14, padding: '10px 14px', background: 'var(--accent-soft)', borderColor: 'rgba(255,90,54,0.28)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                  {dict.claude.untranslatedHeading} ({p.coverage?.pct ?? 0}%)
                </span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--sub)' }}>
                  <span>{dict.claude.targetLangLabel}</span>
                  <input
                    list="sd-prompt-target-langs"
                    value={promptTargetLang}
                    onChange={(e) => setPromptTargetLang(e.target.value)}
                    placeholder={dict.claude.targetLangPlaceholder}
                    data-testid="prompt-target-lang"
                    style={{ width: 112, fontSize: 11.5, padding: '2px 7px', borderRadius: 6, border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--ink)' }}
                  />
                  <datalist id="sd-prompt-target-langs">
                    {TARGET_LANG_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>{opt.label}</option>
                    ))}
                  </datalist>
                </label>
              </div>
              <code className="mono" style={{ fontSize: 11.5, color: 'var(--ink)', overflowWrap: 'anywhere' }}>{claudePrompt}</code>
            </div>
            <button type="button" className="sd-btn primary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => void handleCopyPrompt(claudePrompt)}>
              <Copy size={12} /> {dict.claude.copyBtn}
            </button>
          </div>
        )}

        <div className="sd-tabs">
          <button type="button" className={`sd-tab${tab === 'read' ? ' on' : ''}`} onClick={() => setTab('read')}>
            {dict.tabs.read}
          </button>
          <button type="button" className={`sd-tab${tab === 'summary' ? ' on' : ''}`} onClick={() => setTab('summary')}>
            {dict.tabs.summary}
          </button>
          <button type="button" className={`sd-tab${tab === 'notes' ? ' on' : ''}`} onClick={() => setTab('notes')}>
            {dict.tabs.notes}
            {bundle.notes.length > 0 && <sup>{bundle.notes.length}</sup>}
          </button>

          {tab === 'read' && (
            <div className="sd-seg">
              {(['both', 'ko', 'en'] as const).map((m) => (
                <button key={m} type="button" className={displayMode === m ? 'on' : ''} onClick={() => setDisplayMode(m)}>
                  {dict.mode[m]}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === 'read' && (
          <StudyTranscript
            projectId={p.id}
            cues={cues}
            chapters={chapters}
            paragraphs={bundle.readerDoc.paragraphs}
            notes={bundle.notes}
            activeCueIdx={activeCueIdx}
            displayMode={displayMode}
            targetLang={p.target_lang}
            threeLines={summary3}
            dict={dict}
            lang={lang}
            onSeek={(sec) => stageRef.current?.seekTo(sec)}
            onRepeatCue={(cue) => {
              setLoopRange([cue.start, cue.end]);
              setLoopEnabled(true);
              stageRef.current?.seekTo(cue.start);
              stageRef.current?.play();
            }}
            onNoteSaved={(note) => {
              setBundle((prev) => {
                if (!prev) return prev;
                const filtered = prev.notes.filter((x) => x.id !== note.id);
                return { ...prev, notes: [...filtered, note].sort((a, b) => a.start_sec - b.start_sec) };
              });
            }}
            onToast={onToast}
          />
        )}

        {tab === 'summary' && (
          <StudySummary
            projectId={p.id}
            dict={dict}
            lang={lang}
            onSeek={(sec) => stageRef.current?.seekTo(sec)}
            onToast={onToast}
          />
        )}

        {tab === 'notes' && (
          <StudyNotes
            projectId={p.id}
            notes={bundle.notes}
            dict={dict}
            lang={lang}
            onSeek={(sec) => stageRef.current?.seekTo(sec)}
            onDelete={(noteId) => {
              void apiFetch(`/api/projects/${p.id}/notes/${noteId}`, { method: 'DELETE' }).then(() => {
                setBundle((prev) => prev ? { ...prev, notes: prev.notes.filter((n) => n.id !== noteId) } : prev);
                onToast(dict.read.deletedToast);
              });
            }}
          />
        )}
      </main>

      {showDoneToast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 60, display: 'flex', alignItems: 'center', gap: 10, background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 999, padding: '8px 18px 8px 10px', boxShadow: 'var(--shadow-md)' }}>
          <img src="/brand/duo/party.jpg" alt="" className="duo-art" style={{ width: 34, height: 34, borderRadius: '50%' }} />
          <strong style={{ fontSize: 13.5 }}>{dict.progress.allDone}</strong>
        </div>
      )}
    </div>
  );
}
