/** Shared constants (kept free of three.js so light pages don't pull it in). */
/**
 * Static preview: the firework with the sample wishes only. No backend calls, no /submit, no /admin.
 * Set to false (or build with VITE_PREVIEW_ONLY=false) once the backend is deployed.
 */
export const PREVIEW_ONLY = import.meta.env.VITE_PREVIEW_ONLY !== 'false';

/** Every wish flies in the firework as a polaroid: an uploaded photo or one of the built-in presets. */
export const POLAROID = 'polaroid';

/** Built-in photos a wish can use instead of uploading one (public/presets/preset-01.webp …). */
export const PRESET_COUNT = 18;
export const PRESETS = Array.from({ length: PRESET_COUNT }, (_, i) => {
  const id = `preset-${String(i + 1).padStart(2, '0')}`;
  return { id, src: `/presets/${id}.webp` };
});

/** Accent colour used by the letter (seal, tape, stamp). */
export const ORNAMENT_COLORS = { polaroid: '#c9352a' };

/** Keep in sync with netlify/lib/sanitize.js */
// message: no visible limit; 10 000 code points is only an anti-abuse safety cap
export const LIMITS = { nickname: 24, message: 10000, messageMin: 200 };
