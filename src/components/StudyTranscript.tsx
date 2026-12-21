import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Download, Highlighter, MessageSquare, Repeat, Star } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { formatDuration, getCueDisplaySource, getCueDisplayTarget, isRtlLangCode } from '../lib/format';
import { apiFetch, downloadWithToken, isStaticDemoMode } from '../lib/api';
import { ChapterItem, CueItem } from './VideoStage';

export interface ParagraphDoc {
  id: string;
  chapterNo: number;
  chapterTitle: string;
  start: number;
  end: number;
  source?: string;
  target?: string;
  targetLang?: string;
  rtl?: boolean;
  ko: string;
  en: string;
  cueIndices: number[];
}

export interface StudyNoteItem {
  id: string;
  cue_index: number;
  start_sec: number;
  end_sec: number;
  highlight_color: string;
  memo: string;
  phrase_src: string;
  phrase_dst: string;
  source_text: string;
  target_text: string;
}

interface StudyTranscriptProps {
  projectId: string;
  cues: CueItem[];
  chapters: ChapterItem[];
  paragraphs: ParagraphDoc[];
  notes: StudyNoteItem[];
  activeCueIdx: number;
  displayMode: 'both' | 'ko' | 'en';
  targetLang?: string;
  threeLines: { text: string; start: number }[];
  dict: Dict;
  lang: UiLang;
  onSeek: (sec: number) => void;
  onRepeatCue: (cue: CueItem) => void;
  onNoteSaved: (note: StudyNoteItem) => void;
  onToast: (msg: string) => void;
}

export function StudyTranscript({
  projectId,
  cues,
  chapters,
  paragraphs,
  notes,
  activeCueIdx,
  displayMode,
  targetLang,
  threeLines,
  dict,
  lang,
  onSeek,
  onRepeatCue,
  onNoteSaved,
  onToast,
}: StudyTranscriptProps) {
  const [autoFollow, setAutoFollow] = useState(true);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [memoDraft, setMemoDraft] = useState('');
  const [memoOpen, setMemoOpen] = useState(false);
  const [lookupResult, setLookupResult] = useState<{ term: string; pos: string; meaning: string; note: string } | null>(null);
  const cueRefs = useRef<Map<number, HTMLSpanElement>>(new Map());
  const programmaticScrollRef = useRef(false);

  const noteByCue = new Map<number, StudyNoteItem>();
  for (const n of notes) noteByCue.set(n.cue_index, n);

  // Smooth auto-scroll keeping current sentence at ~35% viewport height; pause on manual scroll.
  useEffect(() => {
    if (!autoFollow || activeCueIdx < 0) return;
    const el = cueRefs.current.get(activeCueIdx);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const targetY = window.innerHeight * 0.35;
    if (rect.top < 110 || rect.top > window.innerHeight * 0.72) {
      programmaticScrollRef.current = true;
      window.scrollTo({ top: window.scrollY + rect.top - targetY, behavior: 'smooth' });
      window.setTimeout(() => { programmaticScrollRef.current = false; }, 500);
    }
  }, [activeCueIdx, autoFollow]);

  useEffect(() => {
    const onWheel = () => { if (!programmaticScrollRef.current) setAutoFollow(false); };
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchmove', onWheel, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', onWheel);
    };
  }, []);

  const saveAction = async (idx: number, patch: { highlightColor?: string; memo?: string; phraseSrc?: string; phraseDst?: string }) => {
    const cue = cues[idx];
    if (!cue) return;
    const res = await apiFetch<{ note: StudyNoteItem }>(`/api/projects/${projectId}/notes`, {
      method: 'POST',
      body: JSON.stringify({
        cueIndex: idx,
        startSec: cue.start,
        endSec: cue.end,
        highlightColor: patch.highlightColor ?? (noteByCue.get(idx)?.highlight_color || ''),
        memo: patch.memo ?? (noteByCue.get(idx)?.memo || ''),
        phraseSrc: patch.phraseSrc ?? '',
        phraseDst: patch.phraseDst ?? '',
        sourceText: getCueDisplaySource(cue),
        targetText: getCueDisplayTarget(cue, targetLang),
      }),
    });
    onNoteSaved(res.note);
    onToast(dict.read.savedToast);
    setMemoOpen(false);
    setMemoDraft('');
  };

  const handleLookup = async (idx: number) => {
    const cue = cues[idx];
    if (!cue) return;
    const sel = window.getSelection()?.toString().trim();
    const term = sel || cue.en.split(/\s+/).find((w) => w.length >= 4) || cue.en.split(/\s+/)[0] || '';
    if (!term) return;
    const res = await apiFetch<{ term: string; pos: string; meaning: string; note: string }>(`/api/projects/${projectId}/lookup`, {
      method: 'POST',
      body: JSON.stringify({ term, contextSrc: getCueDisplaySource(cue), contextDst: getCueDisplayTarget(cue, targetLang), lang }),
    });
    setLookupResult(res);
  };

  return (
    <div style={{ paddingTop: 18 }}>
      {/* Export toolbar */}
      {!isStaticDemoMode() && (
        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap', marginBottom: 14 }}>
          {(['md', 'pdf', 'srt', 'vtt'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              className="sd-chip"
              onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/${fmt}?lang=${lang}`, `${projectId}.${fmt}`)}
            >
              <Download size={12} /> {fmt.toUpperCase()}
            </button>
          ))}
        </div>
      )}

      {/* 3-line preview card */}
      {threeLines.length > 0 && (
        <div className="sd-card" style={{ marginBottom: 22 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--sub)', marginBottom: 8 }}>
            <strong style={{ color: 'var(--ink)' }}>{dict.read.firstThree}</strong>
            <span>{dict.read.clickToSeek}</span>
          </div>
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {threeLines.slice(0, 3).map((item, i) => (
              <li
                key={i}
                style={{ display: 'flex', gap: 10, fontSize: 14.5, lineHeight: 1.55, cursor: 'pointer' }}
                onClick={() => { onSeek(item.start); setAutoFollow(true); }}
              >
                <span className="mono" style={{ color: 'var(--faint)', fontSize: 11.5, minWidth: 46, paddingTop: 3 }}>
                  {formatDuration(item.start)}
                </span>
                <span>{item.text}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Word meaning popover */}
      {lookupResult && (
        <div className="sd-card" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', borderColor: 'var(--accent)' }}>
          <div style={{ fontSize: 13.5 }}>
            <strong>{lookupResult.term}</strong>
            {lookupResult.pos ? <span style={{ color: 'var(--faint)', marginLeft: 6, fontSize: 12 }}>{lookupResult.pos}</span> : null}
            <div style={{ marginTop: 2 }}>{lookupResult.meaning}</div>
          </div>
          <button type="button" className="sd-chip" onClick={() => setLookupResult(null)}>×</button>
        </div>
      )}

      {/* Flowing chaptered prose paragraphs */}
      {chapters.map((ch) => {
        const chParas = paragraphs.filter((p) => p.chapterNo === ch.no);
        if (!chParas.length) return null;
        return (
          <section key={ch.no} style={{ marginTop: ch.no === 1 ? 8 : 38 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent)', marginBottom: 4 }}>
              {String(ch.no).padStart(2, '0')} · {formatDuration(ch.start)}
            </div>
            <h2 className="serif" style={{ fontSize: 22, fontWeight: 600, margin: 0, letterSpacing: '-0.01em' }}>
              {ch.title}
            </h2>
            {ch.note && <p style={{ fontSize: 13.5, color: 'var(--sub)', margin: '4px 0 0' }}>{ch.note}</p>}

            {chParas.map((para) => {
              const paraMemos = para.cueIndices
                .map((ci) => noteByCue.get(ci))
                .filter((n): n is StudyNoteItem => Boolean(n?.memo));
              return (
                <div key={para.id} className="sd-para">
                  <button
                    type="button"
                    className="sd-para-ts mono"
                    onClick={() => { onSeek(para.start); setAutoFollow(true); }}
                  >
                    {formatDuration(para.start)}
                  </button>
                  <div style={{ minWidth: 0 }}>
                    {displayMode !== 'en' && (
                      <div
                        className="sd-prose-ko"
                        dir={para.rtl || isRtlLangCode(targetLang || para.targetLang) ? 'rtl' : undefined}
                        style={para.rtl || isRtlLangCode(targetLang || para.targetLang) ? { textAlign: 'right' } : undefined}
                      >
                        {para.cueIndices.map((ci) => {
                          const cue = cues[ci];
                          if (!cue) return null;
                          const note = noteByCue.get(ci);
                          const dst = getCueDisplayTarget(cue, targetLang || para.targetLang);
                          const cls = [
                            'sd-cue',
                            ci === activeCueIdx ? 'now' : '',
                            note?.highlight_color ? `hl-${note.highlight_color}` : '',
                            note?.phrase_src ? 'starred' : '',
                          ].filter(Boolean).join(' ');
                          return (
                            <span
                              key={ci}
                              ref={(el) => { if (el) cueRefs.current.set(ci, el); else cueRefs.current.delete(ci); }}
                              className={cls}
                              onClick={() => {
                                setSelectedIdx(ci);
                                setMemoOpen(false);
                                onSeek(cue.start);
                                setAutoFollow(true);
                              }}
                            >
                              {dst || (cue.pending ? '...' : '')}{' '}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {displayMode !== 'ko' && (
                      <div className="sd-prose-en" style={displayMode === 'en' ? { fontSize: 16, color: 'var(--ink)', marginTop: 0 } : undefined}>
                        {para.cueIndices.map((ci) => {
                          const cue = cues[ci];
                          if (!cue) return null;
                          return (
                            <span
                              key={ci}
                              className={`sd-cue${ci === activeCueIdx ? ' now' : ''}`}
                              onClick={() => {
                                setSelectedIdx(ci);
                                onSeek(cue.start);
                                setAutoFollow(true);
                              }}
                            >
                              {getCueDisplaySource(cue)}{' '}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Inline sentence study action bar when clicked */}
                    {selectedIdx !== null && para.cueIndices.includes(selectedIdx) && cues[selectedIdx] && (
                      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4, background: 'var(--ink)', color: 'var(--paper)', padding: 5, borderRadius: 10, width: 'fit-content', maxWidth: '100%' }}>
                        <button type="button" onClick={() => void saveAction(selectedIdx, { highlightColor: 'yellow' })} style={{ background: 'transparent', border: 0, color: 'inherit', fontSize: 12, padding: '5px 8px', borderRadius: 6, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                          <Highlighter size={12} /> {dict.read.highlight}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const c = cues[selectedIdx];
                            void saveAction(selectedIdx, { phraseSrc: getCueDisplaySource(c).slice(0, 80), phraseDst: getCueDisplayTarget(c, targetLang).slice(0, 100) });
                          }}
                          style={{ background: 'transparent', border: 0, color: 'inherit', fontSize: 12, padding: '5px 8px', borderRadius: 6, display: 'inline-flex', gap: 4, alignItems: 'center' }}
                        >
                          <Star size={12} /> {dict.read.savePhrase}
                        </button>
                        <button type="button" onClick={() => { setMemoDraft(noteByCue.get(selectedIdx)?.memo || ''); setMemoOpen((v) => !v); }} style={{ background: 'transparent', border: 0, color: 'inherit', fontSize: 12, padding: '5px 8px', borderRadius: 6, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                          <MessageSquare size={12} /> {dict.read.memo}
                        </button>
                        <button type="button" onClick={() => void handleLookup(selectedIdx)} style={{ background: 'transparent', border: 0, color: 'inherit', fontSize: 12, padding: '5px 8px', borderRadius: 6, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                          <BookOpen size={12} /> {dict.read.lookup}
                        </button>
                        <button type="button" onClick={() => onRepeatCue(cues[selectedIdx])} style={{ background: 'transparent', border: 0, color: 'inherit', fontSize: 12, padding: '5px 8px', borderRadius: 6, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                          <Repeat size={12} /> {dict.read.repeat}
                        </button>
                      </div>
                    )}

                    {memoOpen && selectedIdx !== null && para.cueIndices.includes(selectedIdx) && (
                      <div style={{ marginTop: 8, display: 'flex', gap: 6 }}>
                        <input
                          className="sd-input"
                          value={memoDraft}
                          onChange={(e) => setMemoDraft(e.target.value)}
                          placeholder={dict.read.memoPlaceholder}
                        />
                        <button type="button" className="sd-btn primary" onClick={() => void saveAction(selectedIdx, { memo: memoDraft })}>
                          {dict.read.save}
                        </button>
                      </div>
                    )}

                    {paraMemos.map((n) => (
                      <div key={n.id} style={{ marginTop: 8, fontSize: 13, background: 'var(--mark-yellow)', borderLeft: '3px solid #D97706', padding: '7px 11px', borderRadius: '0 8px 8px 0' }}>
                        {n.memo}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}

      {/* Floating Jump-to-current pill when user scrolled manually */}
      {!autoFollow && (
        <button
          type="button"
          className="sd-btn primary"
          onClick={() => setAutoFollow(true)}
          style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 40, boxShadow: 'var(--shadow-md)' }}
        >
          ↓ {dict.read.followNow}
        </button>
      )}
    </div>
  );
}
