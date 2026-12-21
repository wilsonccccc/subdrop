import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, Music, Pause, Play, Plus, Save, Sparkles, Subtitles, Trash2 } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch, downloadWithToken, isStaticDemoMode, mediaUrlWithToken } from '../lib/api';
import { extractYoutubeIdClient, formatDuration } from '../lib/format';
import {
  MOTION_ACCENTS,
  MOTION_TEMPLATES,
  getMotionStageCss,
  renderMotionStageHtml,
} from '../../packages/core/src/motion-stage.mjs';
import { CueItem } from './VideoStage';

export interface MotionScene {
  id: string;
  type: string;
  start: number;
  end: number;
  accent?: string;
  kicker?: string;
  title?: string;
  subtitle?: string;
  sourceNote?: string;
  evidenceCueIds?: number[];
  value?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  label?: string;
  barPct?: number;
  bars?: { label: string; value: number; display?: string; highlight?: boolean }[];
  series?: { label: string; points: number[]; color?: string }[];
  xLabels?: string[];
  marks?: { index: number; label: string }[];
  steps?: { label: string; note?: string; icon?: string }[];
  term?: string;
  definition?: string;
  icon?: string;
  tags?: string[];
  text?: string;
  highlight?: string;
  author?: string;
  chapterNo?: number;
  events?: { date: string; label: string; note?: string }[];
}

interface MotionMixPanelProps {
  projectId: string;
  sourceUrl: string;
  duration: number;
  rightsType: string;
  attribution: string;
  hasLocalVideo: boolean;
  export16Status: string;
  export9Status: string;
  burnStatus: string;
  hasExport16: boolean;
  hasExport9: boolean;
  hasBurnMp4: boolean;
  scenes: MotionScene[];
  cues: CueItem[];
  currentTime: number;
  dict: Dict;
  lang: UiLang;
  onScenesChange: (next: MotionScene[]) => void;
  onSeek: (sec: number) => void;
  onToast: (msg: string) => void;
  onRefreshProject: () => void;
}

interface YtMiniPlayer {
  seekTo: (sec: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  getCurrentTime: () => number;
  destroy: () => void;
}

function defaultSceneForTemplate(type: string, start: number, duration: number, dict: Dict): MotionScene {
  const end = Number(Math.min(duration, start + 6).toFixed(1));
  const id = `mg_${Date.now().toString(36)}`;
  const d = dict.motion.defaults;
  if (type === 'number') {
    return { id, type, start, end, accent: MOTION_ACCENTS[1], value: 100, suffix: '%', label: d.metricLabel, subtitle: '' };
  }
  if (type === 'bar_compare') {
    return {
      id, type, start, end, accent: MOTION_ACCENTS[2], title: d.compareTitle,
      bars: [
        { label: d.optionA, value: 85, display: '85%', highlight: true },
        { label: d.optionB, value: 45, display: '45%' },
      ],
    };
  }
  if (type === 'line_compare') {
    return {
      id, type, start, end, accent: MOTION_ACCENTS[1], title: d.trendTitle,
      series: [{ label: d.metricSeries, points: [20, 42, 65, 90], color: MOTION_ACCENTS[1] }],
      xLabels: ['2022', '2025'],
      marks: [{ index: 3, label: '90' }],
    };
  }
  if (type === 'steps') {
    return {
      id, type, start, end, accent: MOTION_ACCENTS[3], title: d.stepsTitle,
      steps: [
        { icon: 'Rocket', label: d.step1, note: d.step1Note },
        { icon: 'Wrench', label: d.step2, note: d.step2Note },
        { icon: 'Check', label: d.step3, note: d.step3Note },
      ],
    };
  }
  if (type === 'quote') {
    return { id, type, start, end, accent: MOTION_ACCENTS[0], text: d.quoteText, highlight: d.quoteHighlight, author: '' };
  }
  if (type === 'chapter') {
    return { id, type, start, end, accent: MOTION_ACCENTS[0], chapterNo: 1, title: d.chapterTitle, subtitle: '' };
  }
  if (type === 'timeline') {
    return {
      id, type, start, end, accent: MOTION_ACCENTS[4], title: d.timelineTitle,
      events: [
        { date: '2025', label: d.event1, note: '' },
        { date: '2026', label: d.event2, note: '' },
      ],
    };
  }
  return {
    id, type: 'keyword', start, end, accent: MOTION_ACCENTS[0],
    term: d.keywordTerm,
    definition: d.keywordDef,
    tags: [d.keywordTag],
    icon: 'Sparkles',
  };
}

function assignTimelineLanes(scenes: MotionScene[], safeDur: number, stripWidthPx: number) {
  const minPct = Math.min(18, Math.max(4, (68 / Math.max(240, stripWidthPx)) * 100));
  const sorted = [...scenes].sort((a, b) => a.start - b.start);
  const laneEnds: number[] = [];
  const placed = sorted.map((sc) => {
    const leftPct = Math.max(0, Math.min(98, (sc.start / safeDur) * 100));
    const rawWidthPct = ((sc.end - sc.start) / safeDur) * 100;
    const widthPct = Math.min(100 - leftPct, Math.max(minPct, rawWidthPct));
    const rightPct = leftPct + widthPct;
    let lane = laneEnds.findIndex((endPct) => leftPct >= endPct + 0.35);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(rightPct);
    } else {
      laneEnds[lane] = rightPct;
    }
    return { sc, leftPct, widthPct, lane };
  });
  return { placed, laneCount: Math.max(1, laneEnds.length) };
}

function sceneLabelSummary(sc: MotionScene): string {
  return sc.title || sc.term || sc.label || sc.text?.slice(0, 32) || '';
}

export function MotionMixPanel({
  projectId,
  sourceUrl,
  duration,
  rightsType,
  attribution,
  hasLocalVideo,
  export16Status,
  export9Status,
  burnStatus,
  hasExport16,
  hasExport9,
  hasBurnMp4,
  scenes,
  cues,
  currentTime,
  dict,
  lang,
  onScenesChange,
  onSeek,
  onToast,
  onRefreshProject,
}: MotionMixPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(scenes[0]?.id || null);
  const [aspect, setAspect] = useState<'16:9' | '9:16'>('16:9');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewT, setPreviewT] = useState(scenes[0] ? scenes[0].start + 1.4 : 0);
  const [busy, setBusy] = useState(false);
  const [remaking, setRemaking] = useState(false);
  const [brandPreset, setBrandPreset] = useState<{ font: 'pretendard' | 'system' | 'serif'; accent: string; cardStyle: 'glass' | 'paper' | 'minimal' }>({
    font: 'pretendard',
    accent: '#FF5A36',
    cardStyle: 'glass',
  });
  const [stripWidth, setStripWidth] = useState(640);

  useEffect(() => {
    if (isStaticDemoMode()) return;
    void apiFetch<{ preset: typeof brandPreset }>('/api/library/motion-preset')
      .then((d) => { if (d?.preset) setBrandPreset(d.preset); })
      .catch(() => {});
  }, []);
  const stripRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytHostRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YtMiniPlayer | null>(null);
  const canExport = rightsType !== 'personal_study' && !isStaticDemoMode();
  const ytId = !hasLocalVideo ? extractYoutubeIdClient(sourceUrl) : null;

  // Ensure motion-stage CSS is injected once inside document head
  useEffect(() => {
    const id = 'sd-motion-stage-css';
    let style = document.getElementById(id) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = id;
      document.head.appendChild(style);
    }
    style.textContent = getMotionStageCss();
  }, []);

  useEffect(() => {
    if (!selectedId && scenes[0]?.id) setSelectedId(scenes[0].id);
  }, [scenes, selectedId]);

  useEffect(() => {
    const el = stripRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) setStripWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Mount real YouTube embed when `!hasLocalVideo` (ZERO dark gradient fallback! Card sits strictly above iframe.)
  useEffect(() => {
    if (!ytId || !ytHostRef.current) return;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !ytHostRef.current || !window.YT?.Player) return;
      ytHostRef.current.innerHTML = '';
      const host = document.createElement('div');
      ytHostRef.current.appendChild(host);
      ytPlayerRef.current = new window.YT.Player(host, {
        videoId: ytId,
        width: '100%',
        height: '100%',
        playerVars: { fs: 0, modestbranding: 1, rel: 0, playsinline: 1, start: Math.floor(previewT) },
        events: {
          onStateChange: (ev: { data: number }) => {
            const isPl = ev.data === (window.YT?.PlayerState?.PLAYING ?? 1);
            setPreviewPlaying(isPl);
          },
        },
      }) as YtMiniPlayer;
    };

    if (window.YT?.Player) {
      mount();
    } else {
      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); mount(); };
      if (!existing) {
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        s.async = true;
        document.head.appendChild(s);
      }
    }

    const timer = window.setInterval(() => {
      const p = ytPlayerRef.current;
      const playingState = window.YT?.PlayerState?.PLAYING ?? 1;
      const st = (p && typeof (p as unknown as { getPlayerState?: () => number }).getPlayerState === 'function')
        ? (p as unknown as { getPlayerState: () => number }).getPlayerState()
        : -1;
      if (st === playingState && p && typeof p.getCurrentTime === 'function') {
        const t = Number(p.getCurrentTime() || 0);
        if (Number.isFinite(t)) setPreviewT(t);
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      try { ytPlayerRef.current?.destroy?.(); } catch {}
      ytPlayerRef.current = null;
    };
  }, [ytId]);

  const selected = useMemo(() => scenes.find((s) => s.id === selectedId) || null, [scenes, selectedId]);
  const safeDur = Math.max(10, Number(duration || 60));
  const activeCue = useMemo(
    () => cues.find((c) => previewT >= c.start && previewT < c.end) || null,
    [cues, previewT]
  );

  // Sync card preview HTML from the canonical renderer
  const overlayHtml = useMemo(
    () => renderMotionStageHtml(scenes, previewT, { aspect, lang, cue: activeCue, attribution, brandPreset }),
    [scenes, previewT, aspect, lang, activeCue, attribution, brandPreset]
  );
  const inlineCardHtml = useMemo(
    () => renderMotionStageHtml(scenes, previewT, { aspect, lang, inlineCard: true, brandPreset }),
    [scenes, previewT, aspect, lang, brandPreset]
  );

  const { placed, laneCount } = useMemo(
    () => assignTimelineLanes(scenes, safeDur, stripWidth),
    [scenes, safeDur, stripWidth]
  );

  const jumpTo = (t: number) => {
    const clamped = Math.max(0, Math.min(safeDur, t));
    setPreviewT(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
    if (ytPlayerRef.current) ytPlayerRef.current.seekTo(clamped, true);
    onSeek(clamped);
  };

  const togglePreviewPlay = () => {
    if (videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play().catch(() => {});
        setPreviewPlaying(true);
      } else {
        videoRef.current.pause();
        setPreviewPlaying(false);
      }
    } else if (ytPlayerRef.current) {
      if (previewPlaying) {
        ytPlayerRef.current.pauseVideo();
        setPreviewPlaying(false);
      } else {
        ytPlayerRef.current.playVideo();
        setPreviewPlaying(true);
      }
    } else {
      setPreviewPlaying((v) => !v);
    }
  };

  const patchScene = (id: string, patch: Partial<MotionScene>) => {
    onScenesChange(scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleSave = async () => {
    if (isStaticDemoMode()) { onToast(dict.motion.saved); return; }
    setBusy(true);
    try {
      const res = await apiFetch<{ scenes: MotionScene[] }>(`/api/projects/${projectId}/motion`, {
        method: 'PUT',
        body: JSON.stringify({ scenes }),
      });
      onScenesChange(res.scenes);
      onToast(dict.motion.saved);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = async () => {
    if (isStaticDemoMode()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ scenes: MotionScene[] }>(`/api/projects/${projectId}/motion/generate`, {
        method: 'POST',
        body: JSON.stringify({ lang }),
      });
      onScenesChange(res.scenes);
      if (res.scenes[0]) {
        setSelectedId(res.scenes[0].id);
        jumpTo(res.scenes[0].start + 1.2);
      }
      onToast(dict.motion.saved);
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = () => {
    const start = Number(Math.max(0, Math.min(safeDur - 5, currentTime || previewT || 0)).toFixed(1));
    const next = defaultSceneForTemplate('keyword', start, safeDur, dict);
    onScenesChange([...scenes, next].sort((a, b) => a.start - b.start));
    setSelectedId(next.id);
    jumpTo(next.start + 0.8);
  };

  const handleDelete = (id: string) => {
    const next = scenes.filter((s) => s.id !== id);
    onScenesChange(next);
    setSelectedId(next[0]?.id || null);
  };

  const handleExport = async (targetAspect: '16:9' | '9:16') => {
    if (!canExport) return;
    setBusy(true);
    try {
      await apiFetch(`/api/projects/${projectId}/motion`, {
        method: 'PUT',
        body: JSON.stringify({ scenes }),
      });
      await apiFetch(`/api/projects/${projectId}/motion/export`, {
        method: 'POST',
        body: JSON.stringify({ aspect: targetAspect, lang }),
      });
      onToast(dict.motion.exporting);
      onRefreshProject();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBurn = async () => {
    if (!canExport) return;
    setBusy(true);
    try {
      await apiFetch(`/api/projects/${projectId}/burn`, {
        method: 'POST',
        body: JSON.stringify({ aspect, lang }),
      });
      onToast(dict.motion.exporting);
      onRefreshProject();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Burn failed.');
    } finally {
      setBusy(false);
    }
  };

  const localVideoSrc = hasLocalVideo ? mediaUrlWithToken(`/api/projects/${projectId}/media`) : '';

  return (
    <div style={{ paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Action & Aspect bar */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {!isStaticDemoMode() && (
            <button type="button" className="sd-btn" onClick={() => void handleGenerate()} disabled={busy}>
              <Sparkles size={14} /> {dict.motion.generate}
            </button>
          )}
          <button type="button" className="sd-btn" onClick={handleAdd}>
            <Plus size={14} /> {dict.motion.addScene}
          </button>
          <button type="button" className="sd-btn primary" onClick={() => void handleSave()} disabled={busy}>
            <Save size={14} /> {dict.motion.save}
          </button>
        </div>

        <div className="sd-seg">
          <button type="button" className={aspect === '16:9' ? 'on' : ''} onClick={() => setAspect('16:9')}>{dict.motion.preview16}</button>
          <button type="button" className={aspect === '9:16' ? 'on' : ''} onClick={() => setAspect('9:16')}>{dict.motion.preview9}</button>
        </div>
      </div>

      {/* Live Preview Stage */}
      <div className="sd-card" style={{ padding: 12, background: '#0E0D12', borderColor: '#25232D' }}>
        {localVideoSrc ? (
          <div
            className="sd-mg-stage-box"
            style={{
              position: 'relative',
              margin: '0 auto',
              width: aspect === '9:16' ? 'min(100%, 300px)' : '100%',
              aspectRatio: aspect === '9:16' ? '9 / 16' : '16 / 9',
              background: '#16141D',
              borderRadius: 12,
              overflow: 'hidden',
            }}
          >
            <video
              ref={videoRef}
              src={localVideoSrc}
              poster={mediaUrlWithToken(`/api/projects/${projectId}/thumb`)}
              playsInline
              preload="auto"
              muted={false}
              style={{ width: '100%', height: '100%', objectFit: 'contain', opacity: 0.96 }}
              onTimeUpdate={(e) => setPreviewT(e.currentTarget.currentTime)}
              onPlay={() => setPreviewPlaying(true)}
              onPause={() => setPreviewPlaying(false)}
            />
            <div
              style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
              dangerouslySetInnerHTML={{ __html: overlayHtml }}
            />
          </div>
        ) : ytId ? (
          /* Real YouTube playback with ZERO iframe overlay (R6 compliant): card sits strictly ABOVE live video, captions below! */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ minHeight: 92, display: 'flex', flexDirection: 'column', justifyContent: 'center' }} dangerouslySetInnerHTML={{ __html: inlineCardHtml || `<div style="font-size:12px;color:#A19E99;text-align:center;padding:18px">${dict.motion.youtubeSyncNote}</div>` }} />
            <div style={{ position: 'relative', width: aspect === '9:16' ? 'min(100%, 320px)' : '100%', margin: '0 auto', aspectRatio: '16 / 9', background: '#000', borderRadius: 10, overflow: 'hidden' }}>
              <div ref={ytHostRef} style={{ position: 'absolute', inset: 0 }} />
            </div>
            <div style={{ background: '#141318', borderRadius: 10, padding: '10px 14px', textAlign: 'center', minHeight: 54 }}>
              <div style={{ color: '#fff', fontWeight: 700, fontSize: 15, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {activeCue?.ko ? activeCue.ko.replace(/\s*\n\s*/g, ' ') : '\u00A0'}
              </div>
              <div style={{ color: '#DAD7D0', fontSize: 12.5, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {activeCue?.en ? activeCue.en.replace(/\s*\n\s*/g, ' ') : '\u00A0'}
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: '#A19E99', textAlign: 'center' }}>{dict.motion.youtubeSyncNote}</div>
          </div>
        ) : (
          <div style={{ position: 'relative', padding: 20, background: '#16141D', borderRadius: 12, color: '#CFCBC4', textAlign: 'center', fontSize: 13 }}>
            {dict.player.noVideoYet}
            <div style={{ marginTop: 12 }} dangerouslySetInnerHTML={{ __html: inlineCardHtml }} />
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, color: '#E4E1DB', fontSize: 12 }}>
          <button type="button" className="sd-play-btn" style={{ background: '#FF5A36', color: '#fff', width: 32, height: 32 }} onClick={togglePreviewPlay} aria-label="Preview play">
            {previewPlaying ? <Pause size={13} /> : <Play size={13} style={{ marginLeft: 1 }} />}
          </button>
          <span className="mono">{formatDuration(previewT)}</span>
          <input
            type="range"
            min={0}
            max={safeDur}
            step={0.1}
            value={previewT}
            onChange={(e) => jumpTo(Number(e.target.value))}
            style={{ flex: 1, accentColor: '#FF5A36' }}
            aria-label="Preview timeline"
          />
          <span className="mono">{formatDuration(safeDur)}</span>
        </div>
      </div>

      {/* Stacked non-overlapping lane Timeline Strip (long-video safe!) */}
      <div className="sd-card" style={{ padding: 12 }}>
        <div
          ref={stripRef}
          style={{
            position: 'relative',
            height: laneCount * 30 + 12,
            background: 'var(--muted-bg)',
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          {placed.map(({ sc, leftPct, widthPct, lane }) => {
            const active = sc.id === selectedId;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => { setSelectedId(sc.id); jumpTo(sc.start + 1.0); }}
                title={`${sc.type} (${formatDuration(sc.start)} - ${formatDuration(sc.end)})`}
                style={{
                  position: 'absolute',
                  top: 6 + lane * 30,
                  height: 24,
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  zIndex: active ? 5 : 2,
                  borderRadius: 6,
                  border: active ? '2px solid var(--ink)' : '1px solid rgba(255,255,255,0.45)',
                  background: sc.accent || '#FF5A36',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '0 6px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textAlign: 'left',
                  boxShadow: active ? '0 2px 8px rgba(0,0,0,0.3)' : 'none',
                }}
              >
                {dict.motion.templates[sc.type as keyof typeof dict.motion.templates] || sc.type}
              </button>
            );
          })}
          <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${(previewT / safeDur) * 100}%`, width: 2, background: 'var(--ink)', pointerEvents: 'none', zIndex: 6 }} />
        </div>
        {!scenes.length && (
          <div style={{ fontSize: 13, color: 'var(--sub)', textAlign: 'center', marginTop: 10 }}>{dict.motion.noScenes}</div>
        )}

        {/* Plain clickable scene list for reliable picking on 60-min+ videos and 390px mobile */}
        {scenes.length > 0 && (
          <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sub)', marginBottom: 6 }}>{dict.motion.sceneList} ({scenes.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
              {scenes.map((sc) => {
                const active = sc.id === selectedId;
                return (
                  <button
                    key={`row_${sc.id}`}
                    type="button"
                    onClick={() => { setSelectedId(sc.id); jumpTo(sc.start + 1.0); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
                      padding: '6px 8px', borderRadius: 8,
                      border: `1px solid ${active ? 'var(--ink)' : 'var(--line)'}`,
                      background: active ? 'var(--muted-bg)' : 'transparent',
                      fontSize: 12.5,
                    }}
                  >
                    <span className="mono" style={{ color: 'var(--faint)', fontSize: 11, flex: 'none' }}>{formatDuration(sc.start)}</span>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: sc.accent || '#FF5A36', flex: 'none' }} />
                    <strong style={{ fontSize: 11.5, flex: 'none' }}>
                      {dict.motion.templates[sc.type as keyof typeof dict.motion.templates] || sc.type}
                    </strong>
                    <span style={{ color: 'var(--sub)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                      {sceneLabelSummary(sc)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Selected Scene Inspector */}
      {selected && (
        <div className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 14 }}>{dict.motion.templates[selected.type as keyof typeof dict.motion.templates] || selected.type}</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="sd-chip"
                data-testid="remake-scene-btn"
                disabled={remaking || isStaticDemoMode()}
                onClick={async () => {
                  setRemaking(true);
                  try {
                    const res = await apiFetch<{ scenes: MotionScene[] }>(`/api/projects/${projectId}/motion/remake/${selected.id}`, {
                      method: 'POST',
                      body: JSON.stringify({ lang }),
                    });
                    onScenesChange(res.scenes);
                    onToast(dict.motion.remadeToast);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Remake failed.');
                  } finally {
                    setRemaking(false);
                  }
                }}
              >
                <Sparkles size={12} /> {remaking ? dict.motion.remaking : dict.motion.remakeScene}
              </button>
              <button type="button" className="sd-chip" onClick={() => patchScene(selected.id, { start: Math.max(0, Number((selected.start - 1).toFixed(1))), end: Math.max(2.5, Number((selected.end - 1).toFixed(1))) })}>
                {dict.motion.fields.moveEarlier}
              </button>
              <button type="button" className="sd-chip" onClick={() => patchScene(selected.id, { start: Math.min(safeDur - 2.5, Number((selected.start + 1).toFixed(1))), end: Math.min(safeDur, Number((selected.end + 1).toFixed(1))) })}>
                {dict.motion.fields.moveLater}
              </button>
              <button type="button" className="sd-chip" style={{ color: 'var(--bad)' }} onClick={() => handleDelete(selected.id)}>
                <Trash2 size={12} /> {dict.motion.delete}
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
            <label style={{ fontSize: 12, color: 'var(--sub)' }}>
              {dict.motion.fields.template}
              <select
                className="sd-select"
                style={{ marginTop: 4 }}
                value={selected.type}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const tpl = defaultSceneForTemplate(nextType, selected.start, safeDur, dict);
                  patchScene(selected.id, { ...tpl, id: selected.id, start: selected.start, end: selected.end, accent: selected.accent });
                }}
              >
                {MOTION_TEMPLATES.map((t) => (
                  <option key={t} value={t}>{dict.motion.templates[t as keyof typeof dict.motion.templates]}</option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12, color: 'var(--sub)' }}>
              {dict.motion.fields.start}
              <input className="sd-input mono" type="number" step="0.5" min={0} max={safeDur} style={{ marginTop: 4 }} value={selected.start} onChange={(e) => patchScene(selected.id, { start: Number(e.target.value) })} />
            </label>
            <label style={{ fontSize: 12, color: 'var(--sub)' }}>
              {dict.motion.fields.end}
              <input className="sd-input mono" type="number" step="0.5" min={0} max={safeDur} style={{ marginTop: 4 }} value={selected.end} onChange={(e) => patchScene(selected.id, { end: Number(e.target.value) })} />
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--sub)' }}>{dict.motion.fields.accent}</span>
            {MOTION_ACCENTS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => patchScene(selected.id, { accent: hex })}
                style={{
                  width: 22, height: 22, borderRadius: '50%', background: hex,
                  border: selected.accent === hex ? '2.5px solid var(--ink)' : '1px solid rgba(0,0,0,0.15)',
                }}
                aria-label={hex}
              />
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <label style={{ fontSize: 12, color: 'var(--sub)' }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{dict.motion.fields.kicker}</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.kicker || '').length}/28</span>
              </span>
              <input className="sd-input" maxLength={28} style={{ marginTop: 4 }} value={selected.kicker || ''} onChange={(e) => patchScene(selected.id, { kicker: e.target.value })} />
            </label>
            <label style={{ fontSize: 12, color: 'var(--sub)' }}>
              <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{dict.motion.fields.sourceNote}</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.sourceNote || '').length}/44</span>
              </span>
              <input className="sd-input" maxLength={44} style={{ marginTop: 4 }} value={selected.sourceNote || ''} onChange={(e) => patchScene(selected.id, { sourceNote: e.target.value })} />
            </label>
          </div>

          {selected.type === 'number' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                {dict.motion.fields.value}
                <input className="sd-input mono" type="number" style={{ marginTop: 4 }} value={selected.value ?? 0} onChange={(e) => patchScene(selected.id, { value: Number(e.target.value) })} />
              </label>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.prefix}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.prefix || '').length}/12</span>
                </span>
                <input className="sd-input" maxLength={12} style={{ marginTop: 4 }} value={selected.prefix || ''} onChange={(e) => patchScene(selected.id, { prefix: e.target.value })} />
              </label>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.suffix}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.suffix || '').length}/12</span>
                </span>
                <input className="sd-input" maxLength={12} style={{ marginTop: 4 }} value={selected.suffix || ''} onChange={(e) => patchScene(selected.id, { suffix: e.target.value })} />
              </label>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.label}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.label || '').length}/28</span>
                </span>
                <input className="sd-input" maxLength={28} style={{ marginTop: 4 }} value={selected.label || ''} onChange={(e) => patchScene(selected.id, { label: e.target.value })} />
              </label>
            </div>
          )}

          {(selected.type === 'bar_compare' || selected.type === 'steps' || selected.type === 'timeline' || selected.type === 'chapter' || selected.type === 'line_compare' || selected.type === 'number') && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              {selected.type !== 'number' && (
                <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{dict.motion.fields.title}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.title || '').length}/36</span>
                  </span>
                  <input className="sd-input" maxLength={36} style={{ marginTop: 4 }} value={selected.title || ''} onChange={(e) => patchScene(selected.id, { title: e.target.value })} />
                </label>
              )}
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.subtitle}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.subtitle || '').length}/{selected.type === 'number' ? 70 : 64}</span>
                </span>
                <input className="sd-input" maxLength={selected.type === 'number' ? 70 : 64} style={{ marginTop: 4 }} value={selected.subtitle || ''} onChange={(e) => patchScene(selected.id, { subtitle: e.target.value })} />
              </label>
            </div>
          )}

          {selected.type === 'keyword' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.term}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.term || '').length}/32</span>
                </span>
                <input className="sd-input" maxLength={32} style={{ marginTop: 4 }} value={selected.term || ''} onChange={(e) => patchScene(selected.id, { term: e.target.value })} />
              </label>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.definition}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.definition || '').length}/96</span>
                </span>
                <textarea className="sd-textarea" maxLength={96} rows={2} style={{ marginTop: 4 }} value={selected.definition || ''} onChange={(e) => patchScene(selected.id, { definition: e.target.value })} />
              </label>
            </div>
          )}

          {selected.type === 'quote' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{dict.motion.fields.text}</span>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.text || '').length}/90</span>
                </span>
                <textarea className="sd-textarea" maxLength={90} rows={2} style={{ marginTop: 4 }} value={selected.text || ''} onChange={(e) => patchScene(selected.id, { text: e.target.value })} />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{dict.motion.fields.highlight}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.highlight || '').length}/24</span>
                  </span>
                  <input className="sd-input" maxLength={24} style={{ marginTop: 4 }} value={selected.highlight || ''} onChange={(e) => patchScene(selected.id, { highlight: e.target.value })} />
                </label>
                <label style={{ fontSize: 12, color: 'var(--sub)' }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{dict.motion.fields.author}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--faint)' }}>{(selected.author || '').length}/28</span>
                  </span>
                  <input className="sd-input" maxLength={28} style={{ marginTop: 4 }} value={selected.author || ''} onChange={(e) => patchScene(selected.id, { author: e.target.value })} />
                </label>
              </div>
            </div>
          )}

          {selected.type === 'bar_compare' && (
            <label style={{ fontSize: 12, color: 'var(--sub)' }}>
              {dict.motion.fields.items}
              <textarea
                className="sd-textarea mono"
                rows={4}
                style={{ marginTop: 4, fontSize: 12.5 }}
                value={(selected.bars || []).map((b) => `${b.label} | ${b.value} | ${b.display || b.value}`).join('\n')}
                onChange={(e) => {
                  const bars = e.target.value.split('\n').map((l) => l.split('|').map((p) => p.trim())).filter((p) => p[0]).map((p, idx) => ({
                    label: p[0],
                    value: Number(p[1]) || 0,
                    display: p[2] || String(p[1] || 0),
                    highlight: idx === 0,
                  }));
                  patchScene(selected.id, { bars });
                }}
              />
            </label>
          )}
        </div>
      )}

      {/* R6 Brand Preset Card (font, accent, card style saved locally) */}
      <div className="sd-card" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '10px 14px' }}>
        <strong style={{ fontSize: 12.5 }}>{dict.motion.presetLabel}</strong>
        <select
          className="sd-select"
          style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
          value={brandPreset.font}
          onChange={(e) => setBrandPreset((p) => ({ ...p, font: e.target.value as 'pretendard' | 'system' | 'serif' }))}
        >
          <option value="pretendard">{dict.motion.presetFonts.pretendard}</option>
          <option value="system">{dict.motion.presetFonts.system}</option>
          <option value="serif">{dict.motion.presetFonts.serif}</option>
        </select>
        <select
          className="sd-select"
          style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
          value={brandPreset.cardStyle}
          onChange={(e) => setBrandPreset((p) => ({ ...p, cardStyle: e.target.value as 'glass' | 'paper' | 'minimal' }))}
        >
          <option value="glass">{dict.motion.presetStyles.glass}</option>
          <option value="paper">{dict.motion.presetStyles.paper}</option>
          <option value="minimal">{dict.motion.presetStyles.minimal}</option>
        </select>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          {MOTION_ACCENTS.map((hex) => (
            <button
              key={`pr_${hex}`}
              type="button"
              onClick={() => setBrandPreset((p) => ({ ...p, accent: hex }))}
              style={{
                width: 18, height: 18, borderRadius: '50%', background: hex,
                border: brandPreset.accent === hex ? '2.5px solid var(--ink)' : '1px solid rgba(0,0,0,0.15)',
              }}
              aria-label={`Preset ${hex}`}
            />
          ))}
        </div>
        <button
          type="button"
          className="sd-chip"
          style={{ marginLeft: 'auto' }}
          disabled={isStaticDemoMode()}
          onClick={async () => {
            await apiFetch('/api/library/motion-preset', { method: 'PUT', body: JSON.stringify(brandPreset) });
            onToast(dict.motion.presetSaved);
          }}
        >
          <Save size={12} /> {dict.motion.presetSave}
        </button>
      </div>

      {/* Rights-gated MP4 / Burn-in / Audio Export Box */}
      <div className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          {rightsType === 'personal_study' && <Lock size={15} style={{ color: 'var(--warn)', flex: 'none' }} />}
          <strong>{dict.rights[rightsType as keyof typeof dict.rights] || rightsType}</strong>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--sub)', lineHeight: 1.5 }}>
          {rightsType === 'personal_study' ? dict.motion.exportLocked : `${dict.motion.attributionNote} ${dict.motion.noWatermark}`}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="sd-btn accent"
            data-testid="export-16x9-btn"
            disabled={!canExport || busy || export16Status === 'queued' || export16Status === 'processing'}
            onClick={() => void handleExport('16:9')}
          >
            {export16Status === 'processing' || export16Status === 'queued' ? dict.motion.exporting : dict.motion.export16}
          </button>
          <button
            type="button"
            className="sd-btn primary"
            data-testid="export-9x16-btn"
            disabled={!canExport || busy || export9Status === 'queued' || export9Status === 'processing'}
            onClick={() => void handleExport('9:16')}
          >
            {export9Status === 'processing' || export9Status === 'queued' ? dict.motion.exporting : dict.motion.export9}
          </button>
          <button
            type="button"
            className="sd-btn"
            disabled={!canExport || busy || burnStatus === 'queued' || burnStatus === 'processing'}
            onClick={() => void handleBurn()}
          >
            <Subtitles size={13} /> {burnStatus === 'processing' || burnStatus === 'queued' ? dict.motion.exporting : dict.motion.burnBtn}
          </button>
          <button
            type="button"
            className="sd-btn"
            disabled={!canExport || !hasLocalVideo}
            onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/audio?lang=${lang}`, `${projectId}.mp3`)}
          >
            <Music size={13} /> {dict.motion.audioDownload}
          </button>
          <button
            type="button"
            className="sd-btn"
            disabled={isStaticDemoMode()}
            onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/srt?lang=${lang}`, `${projectId}.srt`)}
          >
            <Subtitles size={13} /> {dict.motion.srtDownload}
          </button>
          <button
            type="button"
            className="sd-btn"
            disabled={isStaticDemoMode()}
            onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/ass?lang=${lang}`, `${projectId}.ass`)}
          >
            <Subtitles size={13} /> {dict.motion.assDownload}
          </button>
          {canExport && hasExport16 && (
            <button type="button" className="sd-btn" onClick={() => void downloadWithToken(`/api/projects/${projectId}/motion/download/16x9`, `${projectId}-16x9.mp4`)}>
              <Download size={13} /> {dict.motion.download16}
            </button>
          )}
          {canExport && hasExport9 && (
            <button type="button" className="sd-btn" onClick={() => void downloadWithToken(`/api/projects/${projectId}/motion/download/9x16`, `${projectId}-9x16.mp4`)}>
              <Download size={13} /> {dict.motion.download9}
            </button>
          )}
          {canExport && hasBurnMp4 && (
            <button type="button" className="sd-btn" onClick={() => void downloadWithToken(`/api/projects/${projectId}/burn/download`, `${projectId}-subtitled.mp4`)}>
              <Download size={13} /> {dict.motion.burnDownload}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
