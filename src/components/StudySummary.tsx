import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch } from '../lib/api';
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
  evidence?: { start: number; target?: string; source?: string; ko: string; en: string }[];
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
  onToast?: (msg: string) => void;
}

export function StudySummary({ projectId, dict, lang, onSeek, onToast }: StudySummaryProps) {
  const [summary, setSummary] = useState<SummaryDoc | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [openEv, setOpenEv] = useState<string | null>(null);

  useEffect(() => {
    setLoaded(false);
    void apiFetch<{ summary: SummaryDoc | null }>(`/api/projects/${projectId}/summary?lang=${lang}`)
      .then((res) => setSummary(res.summary || null))
      .catch(() => setSummary(null))
      .finally(() => setLoaded(true));
  }, [projectId, lang]);

  const askPrompt = dict.claude.summaryPrompt.replace('{id}', projectId);

  const copyPrompt = async (txt: string) => {
    try { await navigator.clipboard.writeText(txt); onToast?.(dict.claude.copied); } catch { onToast?.(txt); }
  };

  const renderList = (sectionKey: string, heading: string, items: GroundedItem[] = []) => {
    if (!items.length) return null;
    return (
      <section style={{ marginTop: 22 }}>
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
                            {ev.target || (lang === 'en' ? (ev.en || ev.ko) : (ev.ko || ev.en))}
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

  if (loaded && !summary) {
    return (
      <div className="sd-card" style={{ marginTop: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ fontSize: 14.5 }}>{dict.summary.noSummaryTitle}</strong>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.55 }}>{dict.summary.noSummarySub}</p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: 'var(--muted-bg)', borderRadius: 10, padding: '10px 12px' }}>
          <code className="mono" style={{ fontSize: 12, flex: 1, minWidth: 200, overflowWrap: 'anywhere' }}>{askPrompt}</code>
          <button type="button" className="sd-btn primary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => void copyPrompt(askPrompt)}>
            <Copy size={12} /> {dict.claude.copyBtn}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ paddingTop: 10 }}>
      {summary && (
        <>
          {renderList('3l', dict.summary.threeLines, summary.threeLines)}
          {renderList('kp', dict.summary.keyPoints, summary.keyPoints)}
          {renderList('ch', dict.summary.chapters, summary.chapters)}
          {renderList('qt', dict.summary.quotes, summary.quotes)}
          {renderList('ac', dict.summary.actionItems, summary.actionItems)}
        </>
      )}

      <div className="sd-card" style={{ marginTop: 28, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong style={{ fontSize: 13 }}>{dict.summary.askTitle}</strong>
        <div style={{ fontSize: 12.5, color: 'var(--sub)' }}>{dict.summary.askClaudeNote}</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <code className="mono" style={{ fontSize: 11.5, background: 'var(--muted-bg)', padding: '6px 10px', borderRadius: 8, flex: 1, minWidth: 180, overflowWrap: 'anywhere' }}>
            {dict.claude.askPrefix.replace('{id}', projectId)}
          </code>
          <button
            type="button"
            className="sd-chip"
            onClick={() => void copyPrompt(dict.claude.askPrefix.replace('{id}', projectId))}
          >
            <Copy size={12} /> {dict.claude.copyBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
