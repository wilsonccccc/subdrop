import { Link } from 'react-router-dom';
import { Dict } from '../i18n';

interface NotFoundPageProps {
  dict: Dict;
}

export function NotFoundPage({ dict }: NotFoundPageProps) {
  return (
    <div style={{ maxWidth: 520, margin: '72px auto', padding: '0 18px', textAlign: 'center' }}>
      <img src="/brand/duo/sleep.jpg" alt="" className="duo-art" style={{ width: 156, height: 156, margin: '0 auto 14px', display: 'block' }} />
      <div className="mono" style={{ fontSize: 12, color: 'var(--faint)', marginBottom: 6 }}>404</div>
      <h1 className="serif" style={{ fontSize: 28, margin: '0 0 8px' }}>{dict.notFound.heading}</h1>
      <p style={{ color: 'var(--sub)', fontSize: 14.5, margin: '0 0 22px' }}>{dict.notFound.sub}</p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Link to="/" className="sd-btn primary">{dict.notFound.home}</Link>
        <Link to="/library" className="sd-btn">{dict.notFound.library}</Link>
      </div>
    </div>
  );
}
