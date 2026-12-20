'use client';

import { useState } from 'react';

// Width × height in CSS pixels, as the browser on that device reports them.
export const SCREENS: [name: string, width: number, height: number][] = [
  ['Kiçik telefon (320)', 320, 568],
  ['Android', 360, 740],
  ['iPhone SE', 375, 667],
  ['iPhone 15', 393, 852],
  ['iPhone SE yan', 667, 375],
  ['Telefon yan', 740, 360],
  // 1340×800 pixels at Android's usual 213 dpi; not yet read off a real one.
  ['Galaxy Tab A9 yan', 1007, 601],
  ['Galaxy Tab A9', 601, 1007],
  ['iPad', 820, 1180],
  ['Till 1024', 1024, 768],
  ['Laptop', 1280, 800],
];

export default function ScreensView({ start }: { start: string }) {
  const [typed, setTyped] = useState(start);
  const [path, setPath] = useState(start);
  // Bumped by "Yenilə" so every frame reloads at once.
  const [round, setRound] = useState(0);

  return (
    <div style={{ minHeight: '100vh', background: '#e7e5e4', padding: 16, fontFamily: 'system-ui' }}>
      <form
        onSubmit={e => { e.preventDefault(); setPath(typed.startsWith('/') ? typed : '/' + typed); setRound(r => r + 1); }}
        style={{ display: 'flex', gap: 8, marginBottom: 16, position: 'sticky', top: 0, zIndex: 1 }}
      >
        <input value={typed} onChange={e => setTyped(e.target.value)}
          style={{ flex: 1, maxWidth: 420, padding: '8px 12px', borderRadius: 8, border: '1px solid #a8a29e', font: 'inherit' }} />
        <button type="submit" style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#1c1917', color: '#fff', font: 'inherit' }}>
          Aç / Yenilə
        </button>
        {[['/admin?tab=orders', 'Admin'], ['/seller', 'Satıcı']].map(([p, l]) => (
          <button key={p} type="button" onClick={() => { setTyped(p); setPath(p); setRound(r => r + 1); }}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #a8a29e', background: '#fff', font: 'inherit' }}>
            {l}
          </button>
        ))}
      </form>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        {SCREENS.map(([name, w, h]) => (
          <div key={name}>
            <div style={{ font: '600 13px system-ui', marginBottom: 6 }}>{name} · {w}×{h}</div>
            <iframe key={round} src={path} title={name}
              style={{ width: w, height: h, border: '1px solid #a8a29e', background: '#fff', borderRadius: 8 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
