import { useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { apiFetch, isStaticDemoMode } from '../lib/api';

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
  const [doctor, setDoctor] = useState<DoctorCheck[]>([]);

  const loadAll = async () => {
    if (isStaticDemoMode()) return;
    const doc = await apiFetch<{ checks: DoctorCheck[] }>(`/api/doctor?lang=${lang}`);
    setDoctor(doc.checks || []);
  };

  useEffect(() => { void loadAll(); }, [lang]);

  const copyCmd = async (cmd: string) => {
    try { await navigator.clipboard.writeText(cmd); onToast(dict.claude.copied); } catch { onToast(cmd); }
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
        <p style={{ margin: 0, color: 'var(--sub)', fontSize: 14, lineHeight: 1.55 }}>{dict.settings.kordocSub}</p>
      </div>

      {/* Connect Claude (MCP) */}
      <section className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{dict.settings.connectHeading}</h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--sub)', lineHeight: 1.5 }}>{dict.settings.connectDesc}</p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: 'var(--muted-bg)', borderRadius: 10, padding: '10px 12px' }}>
          <code className="mono" style={{ fontSize: 12.5, flex: 1, minWidth: 180 }}>npx -y github:woocheol33/subdrop setup</code>
          <button type="button" className="sd-chip" onClick={() => void copyCmd('npx -y github:woocheol33/subdrop setup')}>
            <Copy size={12} /> {dict.claude.copyBtn}
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--sub)' }}>{dict.settings.storageNote}</div>
      </section>

      {/* Local environment diagnostics */}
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
