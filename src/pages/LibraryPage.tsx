import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { Dict } from '../i18n';
import { apiFetch, isStaticDemoMode, mediaUrlWithToken } from '../lib/api';
import { formatDuration } from '../lib/format';

interface LibraryItem {
  id: string;
  title: string;
  channel: string;
  duration: number;
  thumbnail_url: string;
  rights_type: string;
  status: string;
  pct: number;
  is_sample: boolean;
  study_progress_pct: number;
  expressionCount: number;
  matches: { kind: string; start: number; ko: string; en: string }[];
}

interface ExpressionItem {
  id: string;
  project_id: string;
  project_title: string;
  start_sec: number;
  phrase_src: string;
  phrase_dst: string;
}

interface LibraryPageProps {
  dict: Dict;
}

interface QueueStatus {
  totalCount: number;
  doneCount: number;
  activeCount: number;
  failedCount: number;
  overallPct: number;
}

interface ReviewCard extends ExpressionItem {
  sm2_interval?: number;
  sm2_ease?: number;
  sm2_reps?: number;
}

export function LibraryPage({ dict }: LibraryPageProps) {
  const [params] = useSearchParams();
  const initialTab = params.get('tab') === 'review' ? 'review' : params.get('tab') === 'expressions' ? 'expressions' : 'videos';
  const [tab, setTab] = useState<'videos' | 'expressions' | 'review' | 'trash'>(initialTab);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [trash, setTrash] = useState<LibraryItem[]>([]);
  const [expressions, setExpressions] = useState<ExpressionItem[]>([]);
  const [dueItems, setDueItems] = useState<ReviewCard[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [queue, setQueue] = useState<QueueStatus | null>(null);

  const load = async () => {
    const [libRes, expRes, trashRes, revRes, qRes] = await Promise.all([
      apiFetch<{ items: LibraryItem[] }>(`/api/library/search?q=${encodeURIComponent(q)}`),
      apiFetch<{ items: ExpressionItem[] }>(`/api/library/expressions?q=${encodeURIComponent(q)}`),
      isStaticDemoMode() ? Promise.resolve({ items: [] }) : apiFetch<{ items: LibraryItem[] }>('/api/library/trash').catch(() => ({ items: [] })),
      isStaticDemoMode() ? Promise.resolve({ dueCount: 0, items: [] }) : apiFetch<{ dueCount: number; items: ReviewCard[] }>('/api/library/review/due').catch(() => ({ dueCount: 0, items: [] })),
      isStaticDemoMode() ? Promise.resolve(null) : apiFetch<QueueStatus>('/api/library/queue-status').catch(() => null),
    ]);
    setItems(libRes.items || []);
    setExpressions(expRes.items || []);
    setTrash(trashRes.items || []);
    setDueItems(revRes.items || []);
    setDueCount(Number(revRes.dueCount || 0));
    setQueue(qRes);
  };

  useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 120);
    return () => window.clearTimeout(t);
  }, [q]);

  const gradeCard = async (noteId: string, quality: 0 | 3 | 4 | 5) => {
    await apiFetch(`/api/library/review/${noteId}`, { method: 'POST', body: JSON.stringify({ quality }) });
    setShowAnswer(false);
    void load();
  };

  const handleTrash = async (id: string) => {
    if (!window.confirm(dict.library.deleteConfirm)) return;
    await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
    void load();
  };

  const handleRestore = async (id: string) => {
    await apiFetch(`/api/projects/${id}/restore`, { method: 'POST', body: JSON.stringify({}) });
    void load();
  };

  const handleHardDelete = async (id: string) => {
    if (!window.confirm(dict.library.hardDeleteConfirm)) return;
    await apiFetch(`/api/projects/${id}?hard=1`, { method: 'DELETE' });
    void load();
  };

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', padding: '32px 18px 90px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
        <h1 className="serif" style={{ fontSize: 30, margin: 0 }}>{dict.library.heading}</h1>
        <div className="sd-seg" style={{ flexWrap: 'wrap' }}>
          <button type="button" className={tab === 'videos' ? 'on' : ''} onClick={() => setTab('videos')}>{dict.library.allVideos}</button>
          <button type="button" className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')} data-testid="tab-review">
            {dict.library.reviewTab}{dueCount > 0 ? ` (${dueCount})` : ''}
          </button>
          <button type="button" className={tab === 'expressions' ? 'on' : ''} onClick={() => setTab('expressions')}>{dict.library.expressions}</button>
          {!isStaticDemoMode() && (
            <button type="button" className={tab === 'trash' ? 'on' : ''} onClick={() => setTab('trash')}>
              {dict.library.trash}{trash.length > 0 ? ` (${trash.length})` : ''}
            </button>
          )}
        </div>
      </div>

      {queue && queue.activeCount > 0 && (
        <div className="sd-card" style={{ marginBottom: 16, padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
            <span>{dict.library.queueHeading} ({queue.doneCount}/{queue.totalCount})</span>
            <span className="mono">{queue.overallPct}%</span>
          </div>
          <div style={{ height: 6, borderRadius: 99, background: 'var(--line)', overflow: 'hidden' }}>
            <div style={{ width: `${queue.overallPct}%`, height: '100%', background: 'var(--accent)' }} />
          </div>
        </div>
      )}

      {tab !== 'trash' && tab !== 'review' && (
        <div style={{ position: 'relative', marginBottom: 20 }}>
          <Search size={15} style={{ position: 'absolute', left: 13, top: 12, color: 'var(--faint)' }} />
          <input
            className="sd-input"
            style={{ paddingLeft: 36 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={dict.library.searchPlaceholder}
          />
        </div>
      )}

      {tab === 'videos' && (
        items.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: 16 }}>
            {items.map((item) => (
              <article key={item.id} className="sd-card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <Link to={`/projects/${item.id}`} style={{ display: 'block', aspectRatio: '16 / 9', background: '#1A191F', position: 'relative', overflow: 'hidden' }}>
                  {item.thumbnail_url && (
                    <img
                      src={mediaUrlWithToken(item.thumbnail_url)}
                      alt={item.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  )}
                  <span className="mono" style={{ position: 'absolute', right: 8, bottom: 8, fontSize: 11, background: 'rgba(0,0,0,0.75)', color: '#fff', padding: '2px 6px', borderRadius: 5 }}>
                    {formatDuration(item.duration)}
                  </span>
                </Link>
                <div style={{ padding: 14, flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 12, color: 'var(--sub)', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>{item.channel}</span>
                    {item.is_sample && <span style={{ fontSize: 11, padding: '1px 6px', borderRadius: 99, background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 }}>{dict.library.sampleBadge}</span>}
                  </div>
                  <Link to={`/projects/${item.id}`} className="serif" style={{ fontSize: 18, fontWeight: 600, color: 'var(--ink)', textDecoration: 'none', lineHeight: 1.25 }}>
                    {item.title}
                  </Link>
                  <div style={{ fontSize: 12, color: 'var(--sub)', marginTop: 'auto', paddingTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{Math.round(item.study_progress_pct)}% {dict.library.studyPct} · {item.expressionCount} {dict.library.phrases}</span>
                    {!isStaticDemoMode() && !item.is_sample && (
                      <button type="button" className="sd-chip" onClick={() => void handleTrash(item.id)} aria-label={dict.library.delete}>
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '56px 16px' }}>
            <img src="/brand/duo/sleep.jpg" alt="" className="duo-art" style={{ width: 148, height: 148, margin: '0 auto 12px', display: 'block' }} />
            <p style={{ color: 'var(--sub)' }}>{dict.library.empty}</p>
          </div>
        )
      )}

      {tab === 'review' && (
        dueItems.length ? (
          <div className="sd-card" style={{ maxWidth: 580, margin: '12px auto', padding: 28, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ fontSize: 12, color: 'var(--sub)' }}>
              {dueItems[0].project_title} · <span className="mono">{formatDuration(dueItems[0].start_sec)}</span> · {dueItems.length} left
            </div>
            <div className="serif" style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.3 }}>{dueItems[0].phrase_src}</div>
            {showAnswer ? (
              <>
                <div style={{ fontSize: 18, color: 'var(--ink)', paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                  {dueItems[0].phrase_dst}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  <button type="button" className="sd-btn" onClick={() => void gradeCard(dueItems[0].id, 0)}>{dict.library.reviewAgain} (1d)</button>
                  <button type="button" className="sd-btn" onClick={() => void gradeCard(dueItems[0].id, 3)}>{dict.library.reviewHard}</button>
                  <button type="button" className="sd-btn primary" onClick={() => void gradeCard(dueItems[0].id, 4)}>{dict.library.reviewGood}</button>
                  <button type="button" className="sd-btn accent" onClick={() => void gradeCard(dueItems[0].id, 5)}>{dict.library.reviewEasy}</button>
                </div>
              </>
            ) : (
              <button type="button" className="sd-btn primary" style={{ alignSelf: 'center' }} onClick={() => setShowAnswer(true)}>
                {dict.library.reviewShowAnswer}
              </button>
            )}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '56px 16px' }}>
            <img src="/brand/duo/party.jpg" alt="" className="duo-art" style={{ width: 140, height: 140, margin: '0 auto 12px', display: 'block' }} />
            <p style={{ color: 'var(--sub)' }}>{dict.library.reviewDone}</p>
          </div>
        )
      )}

      {tab === 'expressions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {expressions.length ? expressions.map((e) => (
            <div key={e.id} className="sd-card" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{e.phrase_src}</div>
                <div style={{ fontSize: 13.5, color: 'var(--sub)', marginTop: 2 }}>{e.phrase_dst}</div>
                <Link to={`/projects/${e.project_id}`} style={{ fontSize: 12, color: 'var(--accent)', display: 'inline-block', marginTop: 6 }}>
                  {e.project_title} · <span className="mono">{formatDuration(e.start_sec)}</span>
                </Link>
              </div>
            </div>
          )) : (
            <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--sub)' }}>{dict.library.empty}</div>
          )}
        </div>
      )}

      {tab === 'trash' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {trash.length ? trash.map((item) => (
            <div key={item.id} className="sd-card" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <div>
                <strong style={{ fontSize: 14.5 }}>{item.title}</strong>
                <div style={{ fontSize: 12, color: 'var(--sub)', marginTop: 2 }}>{item.channel} · <span className="mono">{formatDuration(item.duration)}</span></div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="sd-chip" onClick={() => void handleRestore(item.id)}>
                  <RotateCcw size={12} /> {dict.library.restore}
                </button>
                <button type="button" className="sd-chip" style={{ color: 'var(--bad)' }} onClick={() => void handleHardDelete(item.id)}>
                  <Trash2 size={12} /> {dict.library.deleteForever}
                </button>
              </div>
            </div>
          )) : (
            <div style={{ textAlign: 'center', padding: '48px 16px' }}>
              <img src="/brand/duo/sleep.jpg" alt="" className="duo-art" style={{ width: 130, height: 130, margin: '0 auto 10px', display: 'block' }} />
              <p style={{ color: 'var(--sub)' }}>{dict.library.trashEmpty}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
