import { Download, Trash2 } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { downloadWithToken, isStaticDemoMode } from '../lib/api';
import { formatDuration } from '../lib/format';
import { StudyNoteItem } from './StudyTranscript';

interface StudyNotesProps {
  projectId: string;
  notes: StudyNoteItem[];
  dict: Dict;
  lang: UiLang;
  onSeek: (sec: number) => void;
  onDelete: (noteId: string) => void;
}

export function StudyNotes({ projectId, notes, dict, lang, onSeek, onDelete }: StudyNotesProps) {
  const expressions = notes.filter((n) => n.phrase_src?.trim());
  const highlights = notes.filter((n) => n.highlight_color || n.memo?.trim());

  if (!notes.length) {
    return (
      <div style={{ textAlign: 'center', padding: '56px 16px' }}>
        <img src="/brand/duo/sleep.jpg" alt="" className="duo-art" style={{ width: 168, height: 168, margin: '0 auto 12px', display: 'block' }} />
        <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{dict.notes.emptyTitle}</h3>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--sub)' }}>{dict.notes.emptySub}</p>
      </div>
    );
  }

  return (
    <div style={{ paddingTop: 18 }}>
      {!isStaticDemoMode() && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', marginBottom: 16 }}>
          <button type="button" className="sd-chip" onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/notes-md?lang=${lang}`, `${projectId}-notes.md`)}>
            <Download size={12} /> {dict.notes.exportMd}
          </button>
          <button type="button" className="sd-chip" onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/notes-pdf?lang=${lang}`, `${projectId}-notes.pdf`)}>
            <Download size={12} /> {dict.notes.exportPdf}
          </button>
          <button type="button" className="sd-chip" onClick={() => void downloadWithToken(`/api/projects/${projectId}/export/anki?lang=${lang}`, `${projectId}-anki.csv`)}>
            <Download size={12} /> {dict.notes.exportAnki}
          </button>
        </div>
      )}

      {expressions.length > 0 && (
        <section style={{ marginBottom: 24 }}>
          <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--sub)', margin: '0 0 8px' }}>{dict.notes.expressions}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {expressions.map((e) => (
              <div key={e.id} className="sd-card" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px' }}>
                <button type="button" className="mono" onClick={() => onSeek(e.start_sec)} style={{ background: 'transparent', border: 0, color: 'var(--accent)', fontSize: 12, paddingTop: 2, minWidth: 46, textAlign: 'left' }}>
                  {formatDuration(e.start_sec)}
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{e.phrase_src}</div>
                  <div style={{ fontSize: 13.5, color: 'var(--sub)', marginTop: 2 }}>{e.phrase_dst}</div>
                </div>
                <button type="button" className="sd-chip" onClick={() => onDelete(e.id)} aria-label={dict.notes.delete}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {highlights.length > 0 && (
        <section>
          <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--sub)', margin: '0 0 8px' }}>{dict.notes.highlights}</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {highlights.map((n) => (
              <div key={n.id} className="sd-card" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px' }}>
                <button type="button" className="mono" onClick={() => onSeek(n.start_sec)} style={{ background: 'transparent', border: 0, color: 'var(--accent)', fontSize: 12, paddingTop: 2, minWidth: 46, textAlign: 'left' }}>
                  {formatDuration(n.start_sec)}
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14.5 }}>{n.target_text}</div>
                  {n.source_text && <div style={{ fontSize: 12.5, color: 'var(--sub)', marginTop: 3 }}>{n.source_text}</div>}
                  {n.memo && <div style={{ marginTop: 6, fontSize: 13, background: 'var(--mark-yellow)', padding: '5px 9px', borderRadius: 6 }}>{n.memo}</div>}
                </div>
                <button type="button" className="sd-chip" onClick={() => onDelete(n.id)} aria-label={dict.notes.delete}>
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
