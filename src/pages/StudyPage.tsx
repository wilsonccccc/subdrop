import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Dict, UiLang } from '../i18n';
import { apiFetch, getSessionToken, isStaticDemoMode } from '../lib/api';
import { formatDuration } from '../lib/format';
import { CueItem, VideoStage, VideoStageHandle } from '../components/VideoStage';
import { ShadowingPanel } from '../components/ShadowingPanel';
import { ParagraphDoc, StudyNoteItem, StudyTranscript } from '../components/StudyTranscript';
import { StudySummary, SummaryDoc } from '../components/StudySummary';
import { StudyNotes } from '../components/StudyNotes';
import { MotionMixPanel, MotionScene } from '../components/MotionMixPanel';
import { ProgressPanel } from '../components/ProgressPanel';

interface ProjectMeta {
  id: string;
  title: string;
  channel: string;
  source_url: string;
  source_kind: string;
  duration: number;
  rights_type: string;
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
  export_16x9_status: string;
  export_9x16_status: string;
  burn_status?: string;
  hasExport16?: boolean;
  hasExport9?: boolean;
  hasBurnMp4?: boolean;
}

interface ProjectBundle {
  project: ProjectMeta;
  cues: CueItem[];
  readerDoc: { chapters: { no: number; title: string; start: number; end: number; note?: string }[]; paragraphs: ParagraphDoc[] };
  motion: MotionScene[];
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
  const [tab, setTab] = useState<'read' | 'summary' | 'notes' | 'motion'>('read');
  const [displayMode, setDisplayMode] = useState<'both' | 'ko' | 'en'>('both');
  const [currentTime, setCurrentTime] = useState(0);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopRange, setLoopRange] = useState<[number, number] | null>(null);
  const [rate, setRate] = useState(1);
  const [dueCount, setDueCount] = useState(0);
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
      setErrorText('');
      const sum = await apiFetch<{ summary: SummaryDoc }>(`/api/projects/${projectId}/summary?lang=${lang}`).catch(() => null);
      if (sum?.summary?.threeLines) {
        setSummary3(sum.summary.threeLines.map((x) => ({ text: x.text || '', start: Number(x.start || 0) })));
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Failed to load project.');
    }
  };

  useEffect(() => {
    setBundle(null);
    void loadBundle();
  }, [projectId, lang]);

  // Live SSE progress updates while processing or exporting
  useEffect(() => {
    if (isStaticDemoMode()) return;
    const tok = getSessionToken();
    const es = new EventSource(`/api/projects/${projectId}/events?token=${encodeURIComponent(tok)}`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'export' || msg.type === 'burn') {
          if (msg.stage === 'done') {
            onToast(msg.type === 'burn' ? dict.motion.burnDone : dict.motion.exportDone);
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
        if (msg.status === 'processing' && msg.stage === 'translate') {
          void apiFetch<ProjectBundle>(`/api/projects/${projectId}?lang=${lang}`).then(setBundle).catch(() => {});
        }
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

  // Enforce sentence repeat loop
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

  // Keyboard shortcuts matching study_prototype.html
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
          <button type="button" className={`sd-tab${tab === 'motion' ? ' on' : ''}`} onClick={() => setTab('motion')} data-testid="tab-motion">
            {dict.tabs.motion}
            {bundle.motion.length > 0 && <sup>{bundle.motion.length}</sup>}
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

        {tab === 'motion' && (
          <MotionMixPanel
            projectId={p.id}
            sourceUrl={p.source_url}
            duration={p.duration}
            rightsType={p.rights_type}
            attribution={p.attribution}
            hasLocalVideo={Boolean(p.has_local_video)}
            export16Status={p.export_16x9_status}
            export9Status={p.export_9x16_status}
            burnStatus={p.burn_status || 'idle'}
            hasExport16={Boolean(p.hasExport16)}
            hasExport9={Boolean(p.hasExport9)}
            hasBurnMp4={Boolean(p.hasBurnMp4)}
            scenes={bundle.motion}
            cues={cues}
            currentTime={currentTime}
            dict={dict}
            lang={lang}
            onScenesChange={(next) => setBundle((prev) => (prev ? { ...prev, motion: next } : prev))}
            onSeek={(sec) => stageRef.current?.seekTo(sec)}
            onToast={onToast}
            onRefreshProject={() => void loadBundle()}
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
