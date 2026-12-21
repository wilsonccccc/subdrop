import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch, isStaticDemoMode } from '../lib/api';
import { TARGET_LANG_OPTIONS } from '../lib/format';

interface NewPageProps {
  dict: Dict;
  lang: UiLang;
  onToast: (msg: string) => void;
}

export function NewPage({ dict, lang, onToast }: NewPageProps) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'url' | 'upload' | 'bulk' | 'import'>('url');
  const [url, setUrl] = useState(params.get('url') || '');
  const [bulkText, setBulkText] = useState('');
  const [playlistEntries, setPlaylistEntries] = useState<{ id: string; title: string; channel: string; duration: number; url: string }[]>([]);
  const [playlistSelected, setPlaylistSelected] = useState<Set<string>>(new Set());
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [sourceCredit, setSourceCredit] = useState('');
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState(lang === 'en' ? 'en' : 'ko');
  const [subtitleStyle, setSubtitleStyle] = useState<'koen' | 'ko'>('koen');
  const [glossaryText, setGlossaryText] = useState('');
  const [rightsType, setRightsType] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (isStaticDemoMode()) {
      setErr(dict.demo.banner);
      return;
    }

    if (mode === 'import') {
      if (!importFile) { setErr(dict.newPage.importLabel); return; }
      setSubmitting(true);
      try {
        const text = await importFile.text();
        const parsed = JSON.parse(text);
        const res = await apiFetch<{ project: { id: string } }>('/api/projects/import', {
          method: 'POST',
          body: JSON.stringify(parsed),
        });
        navigate(`/projects/${res.project.id}`);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Invalid JSON file.';
        setErr(msg);
        onToast(msg);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!rightsType) {
      setErr(dict.newPage.rightsRequired);
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'url') {
        const res = await apiFetch<{ project: { id: string } }>('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            url: url.trim(),
            title: title.trim() || undefined,
            sourceLang,
            targetLang,
            subtitleStyle,
            rightsType,
            glossaryText,
            aspectRatios: ['16:9'],
          }),
        });
        navigate(`/projects/${res.project.id}`);
      } else if (mode === 'bulk') {
        if (playlistEntries.length && playlistSelected.size) {
          const chosen = playlistEntries.filter((it) => playlistSelected.has(it.url));
          const res = await apiFetch<{ created: { id: string }[] }>('/api/library/playlist/queue', {
            method: 'POST',
            body: JSON.stringify({ items: chosen, sourceLang, targetLang, subtitleStyle, rightsType }),
          });
          onToast(`${res.created.length} ${dict.newPage.bulkDone}`);
          navigate('/library');
        } else {
          const res = await apiFetch<{ created: { id: string }[] }>('/api/library/bulk', {
            method: 'POST',
            body: JSON.stringify({ text: bulkText, sourceLang, targetLang, subtitleStyle, rightsType }),
          });
          onToast(`${res.created.length} ${dict.newPage.bulkDone}`);
          navigate('/library');
        }
      } else {
        if (!file) { setErr(dict.newPage.uploadLabel); setSubmitting(false); return; }
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', title.trim());
        fd.append('channel', sourceCredit.trim());
        fd.append('sourceLang', sourceLang);
        fd.append('targetLang', targetLang);
        fd.append('rightsType', rightsType);
        fd.append('glossaryText', glossaryText);
        const res = await apiFetch<{ project: { id: string } }>('/api/library/upload', {
          method: 'POST',
          body: fd,
        });
        navigate(`/projects/${res.project.id}`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to create project.';
      setErr(msg);
      onToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', padding: '32px 18px 90px' }}>
      <h1 className="serif" style={{ fontSize: 30, margin: '0 0 6px' }}>{dict.newPage.heading}</h1>
      <p style={{ margin: '0 0 22px', color: 'var(--sub)', fontSize: 14.5 }}>{dict.newPage.sub}</p>

      <div className="sd-seg" style={{ marginBottom: 18, flexWrap: 'wrap', maxWidth: '100%' }}>
        <button type="button" className={mode === 'url' ? 'on' : ''} onClick={() => setMode('url')}>{dict.newPage.urlTab}</button>
        <button type="button" className={mode === 'upload' ? 'on' : ''} onClick={() => setMode('upload')}>{dict.newPage.uploadTab}</button>
        <button type="button" className={mode === 'bulk' ? 'on' : ''} onClick={() => setMode('bulk')}>{dict.newPage.bulkTab}</button>
        <button type="button" className={mode === 'import' ? 'on' : ''} onClick={() => setMode('import')}>{dict.newPage.importTab}</button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {mode === 'url' && (
          <label style={{ fontSize: 13, fontWeight: 600 }}>
            {dict.newPage.urlLabel}
            <input
              type="url"
              required
              className="sd-input"
              style={{ marginTop: 6 }}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={dict.nav.pastePlaceholder}
            />
          </label>
        )}

        {mode === 'upload' && (
          <>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.newPage.uploadLabel}
              <div style={{ marginTop: 6, border: '1.5px dashed var(--line)', borderRadius: 12, padding: 18, textAlign: 'center' }}>
                <Upload size={20} style={{ margin: '0 auto 6px', color: 'var(--sub)' }} />
                <input
                  type="file"
                  accept=".mp4,.mov,.webm,.mkv,.m4v,.mp3,.m4a,.wav,.ogg,.flac,.aac,.opus"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  style={{ maxWidth: '100%' }}
                />
              </div>
            </label>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.newPage.sourceCreditLabel}
              <input
                className="sd-input"
                style={{ marginTop: 6 }}
                value={sourceCredit}
                onChange={(e) => setSourceCredit(e.target.value)}
                placeholder={dict.newPage.sourceCreditPlaceholder}
              />
            </label>
          </>
        )}

        {mode === 'bulk' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.newPage.bulkLabel}
              <textarea
                className="sd-textarea mono"
                rows={4}
                required={!playlistEntries.length}
                style={{ marginTop: 6, fontSize: 12.5 }}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder="https://www.youtube.com/playlist?list=..."
              />
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="sd-chip"
                disabled={playlistBusy || !bulkText.trim()}
                onClick={async () => {
                  const firstLine = bulkText.trim().split(/[\r\n]+/)[0].trim();
                  setPlaylistBusy(true);
                  setErr('');
                  try {
                    const data = await apiFetch<{ entries: typeof playlistEntries }>('/api/library/playlist/inspect', {
                      method: 'POST',
                      body: JSON.stringify({ url: firstLine }),
                    });
                    setPlaylistEntries(data.entries || []);
                    setPlaylistSelected(new Set((data.entries || []).map((e) => e.url)));
                  } catch (error) {
                    setErr(error instanceof Error ? error.message : 'Playlist load failed.');
                  } finally {
                    setPlaylistBusy(false);
                  }
                }}
              >
                {playlistBusy ? dict.newPage.playlistLoading : dict.newPage.playlistLoad}
              </button>
              {playlistEntries.length > 0 && (
                <>
                  <button type="button" className="sd-chip" onClick={() => setPlaylistSelected(new Set(playlistEntries.map((e) => e.url)))}>
                    {dict.newPage.playlistSelectAll}
                  </button>
                  <button type="button" className="sd-chip" onClick={() => setPlaylistSelected(new Set())}>
                    {dict.newPage.playlistSelectNone}
                  </button>
                </>
              )}
            </div>
            {playlistEntries.length > 0 && (
              <div style={{ maxHeight: 210, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 10, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {playlistEntries.map((entry) => (
                  <label key={entry.url} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={playlistSelected.has(entry.url)}
                      onChange={(e) => {
                        setPlaylistSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(entry.url);
                          else next.delete(entry.url);
                          return next;
                        });
                      }}
                    />
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.title}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'import' && (
          <label style={{ fontSize: 13, fontWeight: 600 }}>
            {dict.newPage.importLabel}
            <div style={{ marginTop: 6, border: '1.5px dashed var(--line)', borderRadius: 12, padding: 18, textAlign: 'center' }}>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                style={{ maxWidth: '100%' }}
              />
            </div>
          </label>
        )}

        {mode !== 'import' && mode !== 'bulk' && (
          <label style={{ fontSize: 13, fontWeight: 600 }}>
            {dict.newPage.titleOptional}
            <input className="sd-input" style={{ marginTop: 6 }} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
        )}

        {mode !== 'import' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <label style={{ fontSize: 13, fontWeight: 600 }}>
                {dict.newPage.sourceLang}
                <select className="sd-select" style={{ marginTop: 6 }} value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
                  <option value="auto">{dict.newPage.autoDetect}</option>
                  {TARGET_LANG_OPTIONS.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 13, fontWeight: 600 }}>
                {dict.newPage.targetLang}
                <select className="sd-select" style={{ marginTop: 6 }} value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                  {TARGET_LANG_OPTIONS.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                </select>
              </label>
            </div>

            <label style={{ fontSize: 13, fontWeight: 600 }}>
              {dict.newPage.subtitleStyle}
              <select className="sd-select" style={{ marginTop: 6 }} value={subtitleStyle} onChange={(e) => setSubtitleStyle(e.target.value as 'koen' | 'ko')}>
                <option value="koen">{dict.newPage.styleBoth}</option>
                <option value="ko">{dict.newPage.styleOne}</option>
              </select>
            </label>

            {mode !== 'bulk' && (
              <label style={{ fontSize: 13, fontWeight: 600 }}>
                {dict.newPage.glossaryLabel}
                <textarea className="sd-textarea" rows={2} style={{ marginTop: 6 }} value={glossaryText} onChange={(e) => setGlossaryText(e.target.value)} />
              </label>
            )}

            <fieldset style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 14, margin: 0 }}>
              <legend style={{ fontSize: 13, fontWeight: 700, padding: '0 6px' }}>{dict.newPage.rightsHeading}</legend>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(['own', 'licensed', 'personal_study'] as const).map((rt) => (
                  <label key={rt} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                    <input type="radio" name="rightsType" value={rt} checked={rightsType === rt} onChange={() => setRightsType(rt)} />
                    <span>{dict.rights[rt]}</span>
                  </label>
                ))}
              </div>
              <p style={{ fontSize: 12, color: 'var(--sub)', margin: '10px 0 0', lineHeight: 1.5 }}>{dict.rights.explain}</p>
            </fieldset>
          </>
        )}

        {err && <div style={{ color: 'var(--bad)', fontSize: 13 }}>{err}</div>}

        <button type="submit" className="sd-btn accent" disabled={submitting} style={{ padding: '11px 20px', fontSize: 14.5 }}>
          {submitting
            ? dict.newPage.uploading
            : mode === 'bulk'
              ? dict.newPage.bulkSubmit
              : mode === 'import'
                ? dict.newPage.importSubmit
                : dict.newPage.submit}
        </button>
      </form>
    </div>
  );
}
