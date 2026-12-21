import { useEffect, useState } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { detectInitialLang, getDict, persistLang, UiLang } from './i18n';
import { isStaticDemoMode } from './lib/api';
import { TopBar } from './components/TopBar';
import { StudyPage } from './pages/StudyPage';
import { NewPage } from './pages/NewPage';
import { LibraryPage } from './pages/LibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { TermsPage } from './pages/TermsPage';
import { NotFoundPage } from './pages/NotFoundPage';

export function App() {
  const [lang, setLang] = useState<UiLang>(() => detectInitialLang());
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [toast, setToast] = useState('');
  const dict = getDict(lang);

  useEffect(() => {
    persistLang(lang);
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  };

  return (
    <BrowserRouter>
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        {isStaticDemoMode() && (
          <div style={{ background: 'var(--ink)', color: 'var(--paper)', fontSize: 12, textAlign: 'center', padding: '6px 12px' }}>
            {dict.demo.banner}
          </div>
        )}
        <TopBar
          dict={dict}
          lang={lang}
          theme={theme}
          onToggleLang={() => setLang((l) => (l === 'en' ? 'ko' : 'en'))}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        />

        <div style={{ flex: 1, minWidth: 0 }}>
          <Routes>
            {/* Open straight into the working NASA study screen (no "open demo" gate!) */}
            <Route path="/" element={<StudyPage dict={dict} lang={lang} onToast={showToast} />} />
            <Route path="/projects/:id" element={<StudyPage dict={dict} lang={lang} onToast={showToast} />} />
            <Route path="/new" element={<NewPage dict={dict} lang={lang} onToast={showToast} />} />
            <Route path="/library" element={<LibraryPage dict={dict} />} />
            <Route path="/settings" element={<SettingsPage dict={dict} lang={lang} onToast={showToast} />} />
            <Route path="/terms" element={<TermsPage dict={dict} />} />
            <Route path="*" element={<NotFoundPage dict={dict} />} />
          </Routes>
        </div>

        <footer style={{ borderTop: '1px solid var(--line)', padding: '14px 20px', fontSize: 12, color: 'var(--faint)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span>subdrop · UCHAL (woocheol33)</span>
          <Link to="/terms" style={{ color: 'var(--sub)', textDecoration: 'none' }}>{dict.terms.link}</Link>
        </footer>

        {toast && (
          <div style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 70, background: 'var(--ink)', color: 'var(--paper)', padding: '9px 18px', borderRadius: 999, fontSize: 13, fontWeight: 600, boxShadow: 'var(--shadow-md)' }}>
            {toast}
          </div>
        )}
      </div>
    </BrowserRouter>
  );
}
