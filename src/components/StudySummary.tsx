import React, { useEffect, useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch, isStaticDemoMode } from '../lib/api';
import { formatDuration } from '../lib/format';

interface GroundedItem {
  text?: string;
  title?: string;
  summary?: string;
  no?: number;
  start: number;
  end: number;
  grounded?: boolean;
  mismatchedNumbers?: string[];
  evidence?: { start: number; ko: string; en: string }[];
}

export interface SummaryDoc {
  threeLines: GroundedItem[];
  keyPoints: GroundedItem[];
  chapters: GroundedItem[];
  quotes: GroundedItem[];
  actionItems: GroundedItem[];
}

interface StudySummaryProps {
  projectId: string;
  dict: Dict;
  lang: UiLang;
  onSeek: (sec: number) => void;
}

export function StudySummary({ projectId, dict, lang, onSeek }: StudySummaryProps) {
  const [summary, setSummary] = useState<SummaryDoc | null>(null);
  const [openEv, setOpenEv] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [qaHistory, setQaHistory] = useState<{ q: string; a: string; citations: { start: number; ko: string; en: string }[] }[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await apiFetch<{ summary: SummaryDoc }>(`/api/projects/${projectId}/summary?lang=${lang}`);
    setSummary(res.summary);
  };

  useEffect(() => { void load(); }, [projectId, lang]);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ summary: SummaryDoc }>(`/api/projects/${projectId}/summary/refresh`, {
        method: 'POST',
        body: JSON.stringify({ lang }),
      });
      setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  };

  const ask = async (qRaw?: string) => {
    const q = (qRaw ?? question).trim();
    if (!q) return;
    setQuestion('');
    setLoading(true);
    try {
      const res = await apiFetch<{ answer: string; citations: { start: number; ko: string; en: string }[] }>(`/api/projects/${projectId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: q, lang }),
      });
      setQaHistory((h) => [...h, { q, a: res.answer, citations: res.citations || [] }]);
    } finally {
      setLoading(false);
    }
  };

  const renderList = (sectionKey: string, heading: string, items: GroundedItem[] = []) => {
    if (!items.length) return null;
    return (
      <section style={{ marginTop: 24 }}>
        <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--sub)', margin: '0 0 8px' }}>{heading}</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {items.map((it, i) => {
            const evKey = `${sectionKey}_${i}`;
            const label = it.title ? `${it.no ? `${it.no}. ` : ''}${it.title}` : '';
            const body = it.summary || it.text || '';
            return (
              <div key={evKey} className="sd-card" style={{ padding: '12px 14px' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <button
                    type="button"
                    className="mono"
                    onClick={() => onSeek(it.start)}
                    style={{ background: 'transparent', border: 0, color: 'var(--accent)', fontSize: 12, paddingTop: 2, minWidth: 48, textAlign: 'left', flex: 'none' }}
                  >
                    {formatDuration(it.start)}
                  </button>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 1.55 }}>
                    {label && <strong style={{ display: 'block', marginBottom: 2 }}>{label}</strong>}
                    <span>{body}</span>
                    {it.evidence && it.evidence.length > 0 && (
                      <div style={{ marginTop: 6, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setOpenEv(openEv === evKey ? null : evKey)}
                          style={{ background: 'transparent', border: 0, padding: 0, color: 'var(--sub)', fontSize: 12, textDecoration: 'underline' }}
                        >
                          {dict.summary.evidence}
                        </button>
                        <span style={{ fontSize: 11, color: it.mismatchedNumbers?.length ? 'var(--warn)' : 'var(--ok)' }}>
                          {it.mismatchedNumbers?.length ? dict.summary.mismatch : dict.summary.grounded}
                        </span>
                      </div>
                    )}
                    {openEv === evKey && it.evidence && (
                      <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--sub)', background: 'var(--muted-bg)', borderRadius: 8, padding: '8px 10px' }}>
                        {it.evidence.map((ev, k) => (
                          <div key={k} style={{ marginBottom: 4 }}>
                            <span className="mono" style={{ fontSize: 11, marginRight: 6 }}>[{formatDuration(ev.start)}]</span>
                            {lang === 'en' ? (ev.en || ev.ko) : (ev.ko || ev.en)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div style={{ paddingTop: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        {!isStaticDemoMode() && (
          <button type="button" className="sd-chip" onClick={() => void handleRefresh()} disabled={loading}>
            <RefreshCw size={12} /> {dict.summary.refresh}
          </button>
        )}
      </div>

      {summary && (
        <>
          {renderList('3l', dict.summary.threeLines, summary.threeLines)}
          {renderList('kp', dict.summary.keyPoints, summary.keyPoints)}
          {renderList('ch', dict.summary.chapters, summary.chapters)}
          {renderList('qt', dict.summary.quotes, summary.quotes)}
          {renderList('ac', dict.summary.actionItems, summary.actionItems)}
        </>
      )}

      {/* Ask this video Q&A */}
      <section style={{ marginTop: 30 }}>
        <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--sub)', margin: '0 0 8px' }}>{dict.summary.askTitle}</h3>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          <button type="button" className="sd-chip" onClick={() => void ask(dict.summary.askSample1)}>{dict.summary.askSample1}</button>
          <button type="button" className="sd-chip" onClick={() => void ask(dict.summary.askSample2)}>{dict.summary.askSample2}</button>
        </div>

        {qaHistory.map((item, i) => (
          <div key={i} className="sd-card" style={{ marginBottom: 10, padding: '12px 14px' }}>
            <div style={{ fontWeight: 650, fontSize: 13.5, marginBottom: 6 }}>Q. {item.q}</div>
            <div style={{ fontSize: 14, lineHeight: 1.6 }}>{item.a}</div>
            {item.citations.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {item.citations.map((c, ci) => (
                  <button key={ci} type="button" className="sd-chip mono" onClick={() => onSeek(c.start)}>
                    {formatDuration(c.start)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        <form
          onSubmit={(e) => { e.preventDefault(); void ask(); }}
          style={{ position: 'sticky', bottom: 16, display: 'flex', gap: 8, background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 14, padding: 8, boxShadow: 'var(--shadow-md)' }}
        >
          <input
            className="sd-input"
            style={{ border: 0, padding: '6px 8px' }}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={dict.summary.askPlaceholder}
          />
          <button type="submit" className="sd-btn primary" disabled={loading || !question.trim()}>
            <Send size={13} /> {dict.summary.askButton}
          </button>
        </form>
      </section>
    </div>
  );
}
