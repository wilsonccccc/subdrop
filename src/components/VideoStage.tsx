import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Maximize2, Minimize2, Pause, Play, Repeat } from 'lucide-react';
import { Dict } from '../i18n';
import { extractYoutubeIdClient, formatDuration, getCueDisplaySource, getCueDisplayTarget, isRtlLangCode } from '../lib/format';
import { mediaUrlWithToken } from '../lib/api';

export interface VideoStageHandle {
  seekTo: (sec: number) => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  getCurrentTime: () => number;
  setRate: (rate: number) => void;
  toggleFullscreen: () => void;
}

export interface CueItem {
  start: number;
  end: number;
  source?: string;
  target?: string;
  targetLang?: string;
  translations?: Record<string, string>;
  ko: string;
  en: string;
  pending?: boolean;
}

export interface ChapterItem {
  no: number;
  title: string;
  start: number;
  end: number;
  note?: string;
}

interface VideoStageProps {
  projectId: string;
  sourceUrl: string;
  sourceKind: string;
  hasLocalVideo: boolean;
  duration: number;
  currentTime: number;
  currentCue: CueItem | null;
  activeChapterNo: number;
  chapters: ChapterItem[];
  loopEnabled: boolean;
  rate: number;
  displayMode: 'both' | 'ko' | 'en';
  targetLang?: string;
  dict: Dict;
  onTimeUpdate: (t: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onToggleLoop: () => void;
  onCycleRate: () => void;
  onSeekChapter: (sec: number) => void;
}

interface YtPlayerLike {
  seekTo: (sec: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  getCurrentTime: () => number;
  setPlaybackRate: (r: number) => void;
  getPlayerState: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (el: HTMLElement, opts: unknown) => YtPlayerLike;
      PlayerState: { PLAYING: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export const VideoStage = React.forwardRef<VideoStageHandle, VideoStageProps>(function VideoStage(props, ref) {
  const {
    projectId,
    sourceUrl,
    sourceKind,
    hasLocalVideo,
    duration,
    currentTime,
    currentCue,
    activeChapterNo,
    chapters,
    loopEnabled,
    rate,
    displayMode,
    dict,
    onTimeUpdate,
    onPlayStateChange,
    onToggleLoop,
    onCycleRate,
    onSeekChapter,
  } = props;

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytContainerRef = useRef<HTMLDivElement>(null);
  const ytPlayerRef = useRef<YtPlayerLike | null>(null);
  const [playing, setPlaying] = useState(false);
  const [theater, setTheater] = useState(false);

  const ytId = !hasLocalVideo ? extractYoutubeIdClient(sourceUrl) : null;
  const isAudio = sourceKind === 'audio' && !ytId;
  const localSrc = hasLocalVideo || isAudio ? mediaUrlWithToken(`/api/projects/${projectId}/media`) : '';

  // Initialize YouTube IFrame API with fs=0 and ZERO overlays on the iframe (R6 LEGAL).
  useEffect(() => {
    if (!ytId || !ytContainerRef.current) return;
    let cancelled = false;
    const mount = () => {
      if (cancelled || !ytContainerRef.current || !window.YT?.Player) return;
      ytContainerRef.current.innerHTML = '';
      const host = document.createElement('div');
      ytContainerRef.current.appendChild(host);
      ytPlayerRef.current = new window.YT.Player(host, {
        videoId: ytId,
        width: '100%',
        height: '100%',
        playerVars: { fs: 0, modestbranding: 1, rel: 0, playsinline: 1 },
        events: {
          onStateChange: (ev: { data: number }) => {
            const isPl = ev.data === (window.YT?.PlayerState?.PLAYING ?? 1);
            setPlaying(isPl);
            onPlayStateChange(isPl);
          },
        },
      });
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
      if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function') {
        const t = Number(ytPlayerRef.current.getCurrentTime() || 0);
        if (Number.isFinite(t)) onTimeUpdate(t);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      try { ytPlayerRef.current?.destroy?.(); } catch {}
      ytPlayerRef.current = null;
    };
  }, [ytId]);

  const seekTo = (sec: number) => {
    const safe = Math.max(0, Number(sec || 0));
    if (videoRef.current) {
      videoRef.current.currentTime = safe;
    } else if (ytPlayerRef.current) {
      ytPlayerRef.current.seekTo(safe, true);
    }
    onTimeUpdate(safe);
  };

  const play = () => {
    if (videoRef.current) void videoRef.current.play().catch(() => {});
    else ytPlayerRef.current?.playVideo?.();
  };

  const pause = () => {
    if (videoRef.current) videoRef.current.pause();
    else ytPlayerRef.current?.pauseVideo?.();
  };

  const togglePlay = () => {
    if (playing) pause();
    else play();
  };

  const setRate = (r: number) => {
    if (videoRef.current) videoRef.current.playbackRate = r;
    else ytPlayerRef.current?.setPlaybackRate?.(r);
  };

  useEffect(() => { setRate(rate); }, [rate]);

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      setTheater(false);
    } else if (theater) {
      setTheater(false);
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => setTheater(true));
    } else {
      setTheater(true);
    }
  };

  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setTheater(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && theater) setTheater(false); };
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, [theater]);

  useImperativeHandle(ref, () => ({
    seekTo,
    play,
    pause,
    togglePlay,
    getCurrentTime: () => videoRef.current ? videoRef.current.currentTime : (ytPlayerRef.current?.getCurrentTime?.() || currentTime),
    setRate,
    toggleFullscreen,
  }));

  const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div>
      {/* Wrapper enters fullscreen together so big KO+EN captions ALWAYS travel below the video */}
      <div ref={stageRef} className={`sd-stage-wrap${theater ? ' is-theater' : ''}`}>
        <button type="button" className="sd-fs-exit" onClick={toggleFullscreen}>
          <Minimize2 size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          {dict.player.exitFullscreen}
        </button>

        <div className="sd-player-box">
          {localSrc && !isAudio ? (
            <video
              ref={videoRef}
              src={localSrc}
              poster={mediaUrlWithToken(`/api/projects/${projectId}/thumb`)}
              playsInline
              preload="auto"
              controls={false}
              onClick={togglePlay}
              onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
              onPlay={() => { setPlaying(true); onPlayStateChange(true); }}
              onPause={() => { setPlaying(false); onPlayStateChange(false); }}
            />
          ) : isAudio && localSrc ? (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#E4E2DD', gap: 14, padding: 20 }}>
              <div style={{ fontSize: 13 }}>{dict.player.noVideoYet}</div>
              <audio
                ref={videoRef as unknown as React.RefObject<HTMLAudioElement>}
                src={localSrc}
                controls
                style={{ width: '90%' }}
                onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
                onPlay={() => { setPlaying(true); onPlayStateChange(true); }}
                onPause={() => { setPlaying(false); onPlayStateChange(false); }}
              />
            </div>
          ) : ytId ? (
            /* Zero overlays inside or on top of the YouTube iframe container */
            <div ref={ytContainerRef} style={{ position: 'absolute', inset: 0 }} />
          ) : (
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#ccc', fontSize: 13 }}>
              {dict.player.noVideoYet}
            </div>
          )}
        </div>

        {/* Dedicated 2-line translated/original caption band strictly BELOW the player */}
        <div className="sd-caption-band" aria-live="polite" data-testid="caption-band">
          {displayMode !== 'en' && (() => {
            const dst = getCueDisplayTarget(currentCue, props.targetLang);
            const rtl = isRtlLangCode(props.targetLang || currentCue?.targetLang);
            return (
              <div className="ko" data-testid="caption-ko" dir={rtl ? 'rtl' : undefined}>
                {dst || (currentCue?.pending ? '...' : '\u00A0')}
              </div>
            );
          })()}
          {displayMode !== 'ko' && (
            <div className="en" data-testid="caption-en">
              {getCueDisplaySource(currentCue) || '\u00A0'}
            </div>
          )}
        </div>
      </div>

      {/* Minimal player controls */}
      <div className="sd-ctrl">
        <button type="button" className="sd-play-btn" onClick={togglePlay} aria-label={playing ? dict.player.pause : dict.player.play}>
          {playing ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 1 }} />}
        </button>
        <span className="mono">{formatDuration(currentTime)}</span>
        <div
          className="sd-track"
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            seekTo(frac * duration);
          }}
        >
          <div className="sd-track-line"><i style={{ width: `${pct}%` }} /></div>
        </div>
        <span className="mono" data-testid="duration-display">{formatDuration(duration)}</span>
        <button type="button" className={`sd-chip${loopEnabled ? ' on' : ''}`} onClick={onToggleLoop} title="R">
          <Repeat size={12} /> {dict.player.repeat}
        </button>
        <button type="button" className="sd-chip mono" onClick={onCycleRate} title="S">
          {rate}×
        </button>
        <button type="button" className="sd-chip" onClick={toggleFullscreen} title="V" data-testid="fullscreen-btn">
          <Maximize2 size={12} /> {dict.player.fullscreen}
        </button>
      </div>

      {/* Hairline chapter rows */}
      {chapters.length > 0 && (
        <div className="sd-chapters" aria-label={dict.player.chapters}>
          {chapters.map((ch) => (
            <button
              key={ch.no}
              type="button"
              className={`sd-ch-row${ch.no === activeChapterNo ? ' on' : ''}`}
              onClick={() => onSeekChapter(ch.start)}
            >
              <span className="ts mono">{formatDuration(ch.start)}</span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ch.title}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 10 }}>{dict.player.keysHint}</div>
    </div>
  );
});
