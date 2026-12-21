import { Link } from 'react-router-dom';
import { Dict } from '../i18n';

interface TermsPageProps {
  dict: Dict;
}

export function TermsPage({ dict }: TermsPageProps) {
  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '40px 18px 96px' }}>
      <h1 className="serif" style={{ fontSize: 30, margin: '0 0 12px' }}>{dict.terms.heading}</h1>
      <p style={{ fontSize: 15, color: 'var(--sub)', lineHeight: 1.65, marginBottom: 22 }}>{dict.terms.intro}</p>
      <div className="sd-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {dict.terms.points.map((pt, i) => (
          <div key={i} style={{ fontSize: 14, lineHeight: 1.6, paddingTop: i > 0 ? 10 : 0, borderTop: i > 0 ? '1px solid var(--line)' : 'none' }}>
            {pt}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 22 }}>
        <Link to="/" className="sd-btn primary">{dict.terms.back}</Link>
      </div>
    </div>
  );
}
