import React from 'react';

export interface StudyReaderProps {
  doc: {
    title?: string;
    attribution?: string;
    cues?: { start?: number; end?: number; ko?: string; en?: string }[];
  };
  onSeek?: (seconds: number) => void;
}

export const StudyReader: React.FC<StudyReaderProps> = ({ doc, onSeek }) => {
  const cues = Array.isArray(doc?.cues) ? doc.cues : [];
  return React.createElement(
    'article',
    { style: { fontFamily: 'sans-serif', background: '#FBFAF7', color: '#16151A', border: '1px solid #ECE8E0', borderRadius: 14, padding: 18 } },
    React.createElement('h2', { style: { margin: '0 0 6px', fontSize: 20 } }, doc?.title || 'subdrop'),
    doc?.attribution ? React.createElement('p', { style: { margin: '0 0 12px', fontSize: 12, color: '#6E6A62' } }, doc.attribution) : null,
    cues.map((c, idx) =>
      React.createElement(
        'div',
        {
          key: idx,
          onClick: () => onSeek?.(Number(c.start) || 0),
          style: { display: 'grid', gridTemplateColumns: '50px 1fr', gap: 8, padding: '8px 0', borderTop: '1px solid #ECE8E0', cursor: onSeek ? 'pointer' : 'default' },
        },
        React.createElement('span', { style: { fontFamily: 'monospace', fontSize: 11.5, color: '#6E6A62' } }, `${Math.floor((Number(c.start) || 0) / 60)}:${String(Math.floor((Number(c.start) || 0) % 60)).padStart(2, '0')}`),
        React.createElement(
          'div',
          null,
          c.ko ? React.createElement('div', { style: { fontSize: 15, lineHeight: 1.6 } }, c.ko) : null,
          c.en ? React.createElement('div', { style: { fontSize: 13, color: '#6E6A62', marginTop: 2 } }, c.en) : null
        )
      )
    )
  );
};
