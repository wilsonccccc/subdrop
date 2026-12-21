import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch, isStaticDemoMode } from '../lib/api';

interface ProviderInfo {
  id: string;
  recommended: boolean;
  isLocal: boolean;
  requiresKey: boolean;
  requiresBaseUrl: boolean;
  defaultModel: string;
  models: string[];
  selectedModel: string;
  baseUrl: string;
  hasKey: boolean;
  maskedKey: string;
}

interface AiConfigRes {
  activeProvider: string;
  selectionMode: string;
  providers: ProviderInfo[];
  stt: { provider: string; model: string; backends: { id: string; name: string }[] };
}

interface DoctorCheck {
  key: string;
  name: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
  install: string;
}

interface SettingsPageProps {
  dict: Dict;
  lang: UiLang;
  onToast: (msg: string) => void;
}

export function SettingsPage({ dict, lang, onToast }: SettingsPageProps) {
  const [cfg, setCfg] = useState<AiConfigRes | null>(null);
  const [selectedProv, setSelectedProv] = useState<string>('auto');
  const [models, setModels] = useState<Record<string, string>>({});
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [baseUrls, setBaseUrls] = useState<Record<string, string>>({});
  const [sttProvider, setSttProvider] = useState('auto');
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; detail: string }>>({});
  const [doctor, setDoctor] = useState<DoctorCheck[]>([]);
  const [busy, setBusy] = useState(false);

  const loadAll = async () => {
    if (isStaticDemoMode()) return;
    const [ai, doc] = await Promise.all([
      apiFetch<AiConfigRes>('/api/ai/config'),
      apiFetch<{ checks: DoctorCheck[] }>(`/api/ai/doctor?lang=${lang}`),
    ]);
    setCfg(ai);
    setSelectedProv(ai.selectionMode === 'auto' ? 'auto' : ai.activeProvider);
    setSttProvider(ai.stt.provider);
    const m: Record<string, string> = {};
    const b: Record<string, string> = {};
    for (const p of ai.providers) {
      m[p.id] = p.selectedModel || p.defaultModel;
      b[p.id] = p.baseUrl || '';
    }
    setModels(m);
    setBaseUrls(b);
    setDoctor(doc.checks || []);
  };

  useEffect(() => { void loadAll(); }, [lang]);

  const handleSave = async () => {
    setBusy(true);
    try {
      const updated = await apiFetch<AiConfigRes>('/api/ai/config', {
        method: 'PUT',
        body: JSON.stringify({
          provider: selectedProv,
          models,
          keys,
          baseUrls,
          stt: { provider: sttProvider },
        }),
      });
      setCfg(updated);
      setKeys({});
      onToast(dict.settings.saved);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestResults((r) => ({ ...r, [id]: { ok: true, detail: dict.settings.testing } }));
    try {
      const res = await apiFetch<{ ok: boolean; detail: string }>('/api/ai/test', {
        method: 'POST',
        body: JSON.stringify({
          provider: id,
          model: models[id],
          apiKey: keys[id] || undefined,
          baseUrl: baseUrls[id] || undefined,
        }),
      });
      setTestResults((r) => ({ ...r, [id]: res }));
    } catch (err) {
      setTestResults((r) => ({ ...r, [id]: { ok: false, detail: err instanceof Error ? err.message : 'Failed' } }));
    }
  };

  if (isStaticDemoMode()) {
    return (
      <div style={{ maxWidth: 680, margin: '48px auto', padding: '0 18px', textAlign: 'center' }}>
        <img src="/brand/duo/duo.jpg" alt="" className="duo-art" style={{ width: 160, height: 160, margin: '0 auto 14px', display: 'block' }} />
        <h1 className="serif" style={{ fontSize: 28, margin: '0 0 8px' }}>{dict.settings.heading}</h1>
        <p style={{ color: 'var(--sub)' }}>{dict.demo.banner}</p>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '32px 18px 96px', display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div>
        <h1 className="serif" style={{ fontSize: 30, margin: '0 0 6px' }}>{dict.settings.heading}</h1>
        <p style={{ margin: 0, color: 'var(--sub)', fontSize: 14 }}>{dict.settings.aiSub}</p>
      </div>

      {/* Provider selector */}
      <section className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{dict.settings.aiHeading}</h2>
          <select className="sd-select" style={{ width: 'auto', minWidth: 220 }} value={selectedProv} onChange={(e) => setSelectedProv(e.target.value)}>
            <option value="auto">{dict.settings.autoMode}</option>
            {cfg?.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {dict.settings.providerNames[p.id as keyof typeof dict.settings.providerNames] || p.id}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {cfg?.providers.map((p) => {
            const pName = dict.settings.providerNames[p.id as keyof typeof dict.settings.providerNames] || p.id;
            const pNote = dict.settings.providerNotes[p.id as keyof typeof dict.settings.providerNotes] || '';
            const isSelected = cfg.activeProvider === p.id;
            const aiDoctor = doctor.find((d) => d.key === 'ai');
            const isVerifiedReady = isSelected && aiDoctor ? aiDoctor.status === 'ok' : false;
            const badgeText = p.recommended
              ? dict.settings.recommended
              : p.isLocal
                ? dict.settings.local
                : dict.settings.api;
            const testRes = testResults[p.id];

            return (
              <div key={p.id} style={{ border: `1px solid ${isVerifiedReady ? 'var(--accent)' : isSelected ? 'var(--warn)' : 'var(--line)'}`, borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 14.5 }}>{pName}</strong>
                  <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 99, background: p.recommended ? 'var(--accent-soft)' : 'var(--muted-bg)', color: p.recommended ? 'var(--accent)' : 'var(--sub)', fontWeight: 600 }}>
                    {badgeText}
                  </span>
                  {isVerifiedReady && (
                    <span style={{ fontSize: 11, color: 'var(--ok)', display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600 }}>
                      <CheckCircle2 size={12} /> {dict.settings.active}
                    </span>
                  )}
                  {isSelected && !isVerifiedReady && (
                    <span style={{ fontSize: 11, color: 'var(--warn)', fontWeight: 600 }}>
                      {dict.settings.selectedNotReady}
                    </span>
                  )}
                  <button type="button" className="sd-chip" style={{ marginLeft: 'auto' }} onClick={() => void handleTest(p.id)}>
                    {dict.settings.testBtn}
                  </button>
                </div>

                <div style={{ fontSize: 12.5, color: 'var(--sub)' }}>{pNote}</div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                  <label style={{ fontSize: 11.5, color: 'var(--sub)' }}>
                    {dict.settings.model}
                    <input className="sd-input" style={{ marginTop: 3 }} value={models[p.id] || ''} onChange={(e) => setModels((m) => ({ ...m, [p.id]: e.target.value }))} />
                  </label>
                  {(p.requiresKey || p.id === 'openai-compatible') && (
                    <label style={{ fontSize: 11.5, color: 'var(--sub)' }}>
                      {dict.settings.apiKey} {p.hasKey ? `(${dict.settings.keySaved}: ${p.maskedKey})` : ''}
                      <input type="password" className="sd-input" style={{ marginTop: 3 }} value={keys[p.id] || ''} placeholder={p.hasKey ? p.maskedKey : ''} onChange={(e) => setKeys((k) => ({ ...k, [p.id]: e.target.value }))} />
                    </label>
                  )}
                  {(p.requiresBaseUrl || p.id !== 'claude-cli') && (
                    <label style={{ fontSize: 11.5, color: 'var(--sub)' }}>
                      {dict.settings.baseUrl}
                      <input className="sd-input" style={{ marginTop: 3 }} value={baseUrls[p.id] || ''} onChange={(e) => setBaseUrls((b) => ({ ...b, [p.id]: e.target.value }))} />
                    </label>
                  )}
                </div>

                {testRes && (
                  <div style={{ fontSize: 12, color: testRes.ok ? 'var(--ok)' : 'var(--bad)', overflowWrap: 'anywhere' }}>
                    {testRes.detail}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ fontSize: 12, color: 'var(--sub)' }}>{dict.settings.storageNote}</div>
      </section>

      {/* STT Backend */}
      <section className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{dict.settings.sttHeading}</h2>
        <select className="sd-select" value={sttProvider} onChange={(e) => setSttProvider(e.target.value)}>
          {cfg?.stt.backends.map((b) => (
            <option key={b.id} value={b.id}>{b.id === 'auto' ? dict.settings.sttAuto : b.name}</option>
          ))}
        </select>
        <div style={{ fontSize: 12, color: 'var(--sub)', overflowWrap: 'anywhere' }}>{dict.settings.sttNote}</div>
        <div>
          <button type="button" className="sd-btn primary" disabled={busy} onClick={() => void handleSave()}>
            {dict.settings.saveBtn}
          </button>
        </div>
      </section>

      {/* System Diagnostics (wrapping cleanly at 390px — zero overflow!) */}
      <section className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{dict.settings.doctorHeading}</h2>
          <button type="button" className="sd-chip" onClick={() => void loadAll()}>
            <RefreshCw size={12} /> {dict.settings.doctorRun}
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {doctor.map((c) => (
            <div key={c.key} style={{ borderTop: '1px solid var(--line)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13.5 }}>{c.name}</strong>
                <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: c.status === 'ok' ? 'var(--ok)' : c.status === 'warn' ? 'var(--warn)' : 'var(--bad)' }}>
                  {c.status.toUpperCase()}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--sub)', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{c.detail}</div>
              {c.install && <code className="mono" style={{ fontSize: 11.5, color: 'var(--ink)', overflowWrap: 'anywhere', wordBreak: 'break-all' }}>{c.install}</code>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
