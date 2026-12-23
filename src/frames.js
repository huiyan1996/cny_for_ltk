/**
 * Polaroid frame colours a visitor can choose when writing a wish.
 * One source for the 3D scene (canvas painting + edge material) and the pages (CSS previews).
 * Keep the ids in sync with FRAMES in netlify/lib/sanitize.js (first = default).
 */
export const FRAMES = [
  {
    id: 'gold',
    // diagonal bands of light and shade, like foil catching the light
    stops: [[0, '#a8792a'], [0.18, '#e9c878'], [0.32, '#f6e2a6'], [0.48, '#c89a45'], [0.66, '#ecd08a'], [0.82, '#b88a36'], [1, '#d9b462']],
    ink: '#3a2810',                  // nickname
    sub: 'rgba(92, 60, 14, 0.85)',   // number + date
    star: 'rgba(255, 246, 214, 0.95)',
    sparkle: 'rgba(255, 250, 225, 0.35)',
    bevel: 'rgba(255, 244, 205, 0.55)',
    edge: { color: 0xd6a94e, metalness: 0.8, roughness: 0.3 },
  },
  {
    id: 'red',
    stops: [[0, '#5e0b12'], [0.2, '#a3161f'], [0.33, '#d23a3f'], [0.5, '#8c121b'], [0.68, '#c0272e'], [0.84, '#6e0e15'], [1, '#9d1a22']],
    ink: '#fbe7b5',
    sub: 'rgba(246, 214, 150, 0.85)',
    star: 'rgba(246, 222, 160, 0.95)',
    sparkle: 'rgba(255, 210, 190, 0.22)',
    bevel: 'rgba(255, 190, 170, 0.35)',
    edge: { color: 0x8e1a22, metalness: 0.55, roughness: 0.32 },
  },
  {
    id: 'black',
    stops: [[0, '#08080a'], [0.2, '#26262c'], [0.32, '#4a4a52'], [0.5, '#141418'], [0.68, '#33333a'], [0.84, '#0c0c0f'], [1, '#1e1e23']],
    ink: '#f1dca2',
    sub: 'rgba(233, 200, 120, 0.8)',
    star: 'rgba(233, 200, 120, 0.95)',
    sparkle: 'rgba(255, 240, 200, 0.16)',
    bevel: 'rgba(255, 240, 210, 0.22)',
    edge: { color: 0x18181c, metalness: 0.6, roughness: 0.25 },
  },
];

export const DEFAULT_FRAME = FRAMES[0].id;

/** The frame for a wish (older wishes without one are gold). */
export const frameOf = (id) => FRAMES.find((f) => f.id === id) || FRAMES[0];

/** CSS custom properties for a polaroid preview: background + caption colour. */
export function frameStyle(id) {
  const f = frameOf(id);
  const bg = `linear-gradient(142deg, ${f.stops.map(([o, c]) => `${c} ${Math.round(o * 100)}%`).join(', ')})`;
  return { '--frame-bg': bg, '--frame-ink': f.ink, '--frame-sub': f.sub };
}
