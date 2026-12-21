import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Link2, Moon, Sun } from 'lucide-react';
import { Dict, UiLang } from '../i18n';
import { isLikelyValidUrl } from '../lib/format';

interface TopBarProps {
  dict: Dict;
  lang: UiLang;
  theme: 'light' | 'dark';
  onToggleLang: () => void;
  onToggleTheme: () => void;
}

export function TopBar({ dict, lang, theme, onToggleLang, onToggleTheme }: TopBarProps) {
  const [url, setUrl] = useState('');
  const navigate = useNavigate();
  const loc = useLocation();
  const valid = isLikelyValidUrl(url);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    navigate(`/new?url=${encodeURIComponent(url.trim())}`);
    setUrl('');
  };

  return (
    <header className="sd-top">
      <Link to="/" className="sd-brand" aria-label={dict.brand}>
        <img src="/brand/duo/mark.jpg" alt="" />
        <span>{dict.brand}</span>
      </Link>

      <form className="sd-paste" onSubmit={handleSubmit}>
        <Link2 size={15} style={{ color: 'var(--faint)', flex: 'none' }} aria-hidden="true" />
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={dict.nav.pastePlaceholder}
          aria-label={dict.nav.pastePlaceholder}
        />
        <button type="submit" className={valid ? 'ready' : ''}>{dict.nav.pasteGo}</button>
      </form>

      <nav className="sd-nav" aria-label="Primary">
        <Link to="/new" className={loc.pathname === '/new' ? 'active' : ''}>{dict.nav.newVideo}</Link>
        <Link to="/library" className={loc.pathname === '/library' ? 'active' : ''}>{dict.nav.library}</Link>
        <Link to="/settings" className={loc.pathname === '/settings' ? 'active' : ''}>{dict.nav.settings}</Link>
        <button type="button" className="sd-lang-btn" onClick={onToggleLang} aria-label="Switch language">
          {dict.nav.langSwitch}
        </button>
        <button
          type="button"
          className="sd-nav-btn"
          onClick={onToggleTheme}
          title={theme === 'light' ? dict.nav.dark : dict.nav.light}
          aria-label={theme === 'light' ? dict.nav.dark : dict.nav.light}
        >
          {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
        </button>
      </nav>
    </header>
  );
}
