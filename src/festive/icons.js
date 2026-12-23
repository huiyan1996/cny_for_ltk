/**
 * Flat red paper-cut style New Year icons, drawn on a 2D canvas (no image files).
 * Used by the 3D firework (as one texture atlas) and by the submit page background.
 *
 * Every icon is drawn inside a 100 × 100 box centred on (0, 0) with a single fill colour; the
 * light lines inside an icon are real holes ("destination-out"), so the sky shows through.
 */
const TAU = Math.PI * 2;
/** Self-hosted brush font subset (public/fonts/cny-brush.woff2): only 贺新年福春羊丁未大吉 and 2 0 7. */
export const BRUSH = '"CNY Brush", "Ma Shan Zheng", "Kaiti SC", KaiTi, serif';

/** Canvas text does not wait for web fonts: load the brush font first (gives up after 2.5 s). */
export function brushFontReady() {
  if (!document.fonts?.load) return Promise.resolve();
  return Promise.race([
    document.fonts.load('200px "CNY Brush"', '贺新年福').catch(() => {}),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
}

/* ---------------------------------------------------------------- helpers */
const circle = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const oval = (g, x, y, rx, ry, a = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, TAU); g.fill(); };
const path = (g, d) => g.fill(new Path2D(d));
const line = (g, d, w) => { g.lineWidth = w; g.stroke(new Path2D(d)); };
const box = (g, x, y, w, h, r = 0) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
/** Run `fn` as an eraser: whatever it draws becomes a hole. */
function cut(g, fn) {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  fn();
  g.restore();
}
function text(g, s, px, y = 0) {
  g.font = `${px}px ${BRUSH}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(s, 0, y);
}

/* ---------------------------------------------------------------- the icons */
const DRAW = {
  lantern(g) {
    box(g, -13, -38, 26, 8, 2);
    oval(g, 0, -4, 38, 28);
    box(g, -13, 22, 26, 8, 2);
    line(g, 'M0 -38V-48M-7 30V46M0 30V49M7 30V46', 3);
    cut(g, () => line(g, 'M0 -32V24M-9 -31C-24 -16 -24 8 -9 23M9 -31C24 -16 24 8 9 23M-18 -28C-42 -12 -42 4 -18 20M18 -28C42 -12 42 4 18 20', 2.4));
  },
  dumpling(g) {
    path(g, 'M-46 16C-44 -18 -22 -34 2 -34C28 -34 45 -14 46 16C30 28 -28 28 -46 16Z');
    cut(g, () => {
      line(g, 'M-38 12C-34 -10 -18 -22 2 -22C22 -22 35 -8 38 12', 2.6);
      line(g, 'M-34 -9L-27 -3M-23 -22L-17 -14M-8 -30L-5 -21M9 -30L8 -21M24 -23L19 -14M35 -10L28 -4', 2.6);
    });
  },
  ingot(g) {
    path(g, 'M-48 -14C-36 -8 -26 -4 -20 -2C-18 -24 18 -24 20 -2C26 -4 36 -8 48 -14C46 14 32 28 0 28C-32 28 -46 14 -48 -14Z');
    cut(g, () => line(g, 'M-22 -1C-10 6 10 6 22 -1M-34 10C-28 18 -20 21 -10 22', 2.8));
  },
  mandarin(g) {
    oval(g, 0, 8, 34, 31);
    path(g, 'M2 -23C8 -44 28 -46 40 -40C34 -26 20 -18 2 -23Z');
    line(g, 'M0 -22C-2 -30 -4 -34 -8 -38', 4);
    cut(g, () => {
      line(g, 'M6 -25C16 -30 24 -34 32 -37', 2);
      line(g, 'M-22 2C-20 -8 -14 -13 -6 -15', 3.4);
      for (const [x, y] of [[8, 16], [18, 6], [-4, 24], [14, 26]]) circle(g, x, y, 1.6);
    });
  },
  haws(g) {
    line(g, 'M-46 46L42 -42', 4);
    for (const [x, y] of [[-21, 21], [-3, 3], [15, -15], [32, -32]]) circle(g, x, y, 14.5);
    cut(g, () => {
      for (const [x, y] of [[-21, 21], [-3, 3], [15, -15], [32, -32]]) line(g, `M${x - 9} ${y - 1}A9 9 0 0 1 ${x - 1} ${y - 9}`, 2.6);
      line(g, 'M-17 5L-5 17M1 -13L13 -1M19 -31L31 -19', 2);
    });
  },
  envelope(g) {
    box(g, -27, -42, 54, 84, 5);
    cut(g, () => {
      line(g, 'M-27 -20C-12 -6 12 -6 27 -20', 2.6);
      g.beginPath(); g.arc(0, -8, 10, 0, TAU); g.fill();
      line(g, 'M-17 32H17', 2.4);
    });
    circle(g, 0, -8, 7);
    cut(g, () => g.fillRect(-2.4, -10.4, 4.8, 4.8));
  },
  fu(g) {
    g.save(); g.rotate(Math.PI / 4); box(g, -33, -33, 66, 66, 3);
    cut(g, () => { g.lineWidth = 2; g.strokeRect(-28, -28, 56, 56); });
    g.restore();
    cut(g, () => text(g, '福', 48, 2));
  },
  coin(g) {
    circle(g, 0, 0, 36);
    cut(g, () => {
      g.lineWidth = 2.6; g.beginPath(); g.arc(0, 0, 29, 0, TAU); g.stroke();
      g.fillRect(-10, -10, 20, 20);
      line(g, 'M0 -24V-15M0 24V15M-24 0H-15M24 0H15', 3);
    });
  },
  firework(g) {
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU, r0 = i % 2 ? 18 : 12, r1 = i % 2 ? 32 : 41, c = Math.cos(a), s = Math.sin(a);
      line(g, `M${c * r0} ${s * r0}L${c * r1} ${s * r1}`, 2);
      circle(g, c * (r1 + 5), s * (r1 + 5), i % 2 ? 1.5 : 2.1);
    }
  },
  plum(g) {
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU - Math.PI / 2; circle(g, Math.cos(a) * 21, Math.sin(a) * 21, 18); }
    circle(g, 0, 0, 14);
    cut(g, () => {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU - Math.PI / 2, r = i % 2 ? 13 : 19;
        line(g, `M${Math.cos(a) * 6} ${Math.sin(a) * 6}L${Math.cos(a) * r} ${Math.sin(a) * r}`, 1.6);
        circle(g, Math.cos(a) * r, Math.sin(a) * r, 2.2);
      }
    });
  },
  cracker(g) {
    g.save(); g.rotate(0.5);
    box(g, -15, -26, 30, 62, 3);
    line(g, 'M0 -26C2 -36 12 -34 11 -46', 3);
    cut(g, () => line(g, 'M-15 -17H15M-15 27H15', 3));
    g.restore();
    line(g, 'M25 -44L33 -49M28 -36L38 -35M18 -46L18 -50', 2.4);
  },
  crackers(g) { // a little string of firecrackers
    line(g, 'M0 -48V38', 3);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
      g.save(); g.translate(s * 3, -34 + i * 16); g.rotate(s * -0.95);
      box(g, -5, 0, 10, 25, 2);
      cut(g, () => g.fillRect(-5, 5, 10, 2));
      g.restore();
    }
    line(g, 'M-4 38L-8 49M0 38V50M4 38L8 49', 2.4);
  },
  cloud(g) {
    path(g, 'M-46 20C-52 4 -36 -8 -25 -2C-24 -26 8 -32 14 -10C28 -18 46 -6 42 10C50 12 48 22 40 22H-40Z');
    cut(g, () => line(g, 'M-34 13C-38 4 -26 0 -23 7C-22 12 -28 12 -28 9M-13 12C-20 -14 10 -20 8 0C7 9 -5 8 -3 0M20 13C16 0 34 -2 33 8C32 13 26 12 27 8', 2.8));
  },
  fish(g) {
    path(g, 'M-44 4C-30 -26 8 -26 22 -4C30 -18 40 -22 48 -22C42 -8 42 10 48 26C38 24 30 20 22 8C6 30 -32 28 -44 4Z');
    path(g, 'M-14 -18C-8 -32 8 -32 14 -27L6 -14Z');
    cut(g, () => {
      circle(g, -29, -1, 3.4);
      line(g, 'M-18 -13C-11 -4 -11 8 -18 17', 2.6);
      line(g, 'M-6 -10C-1 -5 -1 0 -6 3M4 -9C9 -4 9 1 4 4M-4 6C1 10 1 14 -4 17M8 6C12 9 11 12 7 15', 2.2);
      line(g, 'M28 2L43 -12M29 5L43 15', 2);
    });
  },
  fan(g) {
    path(g, 'M0 38L-48 -8C-30 -40 30 -40 48 -8Z');
    cut(g, () => {
      line(g, 'M-25 14C-14 -4 14 -4 25 14', 2.6);
      for (let i = -3; i <= 3; i++) { const a = -Math.PI / 2 + i * 0.235; line(g, `M0 36L${Math.cos(a) * 72} ${36 + Math.sin(a) * 72}`, 1.8); }
    });
    circle(g, 0, 38, 5);
  },
  knot(g) {
    g.save(); g.translate(0, -12); g.rotate(Math.PI / 4);
    box(g, -20, -20, 40, 40, 4);
    for (const [x, y] of [[-20, -10], [-20, 10], [20, -10], [20, 10], [-10, -20], [10, -20], [-10, 20], [10, 20]]) circle(g, x, y, 7.5);
    cut(g, () => {
      line(g, 'M-20 -10H20M-20 0H20M-20 10H20M-10 -20V20M0 -20V20M10 -20V20', 2);
      for (const [x, y] of [[-21, -10], [-21, 10], [21, -10], [21, 10], [-10, -21], [10, -21], [-10, 21], [10, 21]]) circle(g, x, y, 2.8);
    });
    g.restore();
    line(g, 'M0 -44V-50M0 22V30M-6 32V50M-2 32V50M2 32V50M6 32V50', 2.6);
    box(g, -8, 27, 16, 6, 2);
  },
  year(g) {
    g.save(); g.rotate(-0.3); g.transform(1, 0, -0.18, 1, 0, 0); text(g, '2027', 56, 0);
    line(g, 'M-42 27C-16 18 14 30 44 17', 4);
    g.restore();
  },
  goat(g) { // 2027 is the year of the goat
    line(g, 'M-9 -20C-18 -44 -47 -38 -44 -16C-42 0 -23 0 -25 -13', 8);
    line(g, 'M9 -20C18 -44 47 -38 44 -16C42 0 23 0 25 -13', 8);
    path(g, 'M-14 2C-26 -1 -35 5 -39 14C-29 18 -19 16 -13 10Z');
    path(g, 'M14 2C26 -1 35 5 39 14C29 18 19 16 13 10Z');
    path(g, 'M-19 -12C-20 10 -15 34 0 37C15 34 20 10 19 -12Z');
    for (const [x, y, r] of [[-12, -19, 9], [0, -24, 11], [12, -19, 9], [0, -14, 12]]) circle(g, x, y, r);
    path(g, 'M-7 33L0 50L7 33Z');
    cut(g, () => {
      circle(g, -9, 4, 3); circle(g, 9, 4, 3);
      line(g, 'M-6 22L0 27L6 22M0 27V31', 2.6);
      line(g, 'M-17 -9C-12 -3 -6 -3 -4 -8C-2 -3 2 -3 4 -8C6 -3 12 -3 17 -9', 2.6);
    });
  },
  tangyuan(g) {
    for (const [x, y] of [[-20, -8], [0, -13], [20, -8]]) circle(g, x, y, 12);
    path(g, 'M-44 -3H44C42 20 26 32 16 34V39H-16V34C-26 32 -42 20 -44 -3Z');
    cut(g, () => {
      line(g, 'M-44 -2H44', 2.4);
      line(g, 'M-32 12C-26 4 -20 20 -14 12C-8 4 -4 20 2 12C8 4 14 20 20 12C25 5 29 14 32 12', 2.6);
    });
    line(g, 'M-14 -32C-20 -38 -8 -42 -14 -49M8 -32C2 -38 14 -42 8 -49', 3);
  },
  grapes(g) {
    for (const [x, y] of [[-21, -12], [-2, -14], [17, -11], [-13, 4], [6, 4], [-4, 20], [13, 18], [2, 34]]) circle(g, x, y, 10.5);
    line(g, 'M-2 -20C-4 -32 4 -38 10 -44', 4);
    path(g, 'M0 -26C8 -44 30 -42 36 -32C26 -20 12 -18 0 -26Z');
    cut(g, () => { for (const [x, y] of [[-21, -12], [-2, -14], [17, -11], [-13, 4], [6, 4], [-4, 20], [13, 18], [2, 34]]) line(g, `M${x - 6} ${y}A6 6 0 0 1 ${x} ${y - 6}`, 2); });
  },
  strawberry(g) {
    path(g, 'M0 44C-26 30 -42 4 -32 -12C-24 -24 -8 -22 0 -16C8 -22 24 -24 32 -12C42 4 26 30 0 44Z');
    path(g, 'M0 -14L-24 -27L-9 -29L-13 -44L0 -32L13 -44L9 -29L24 -27Z');
    cut(g, () => {
      line(g, 'M-26 -20C-12 -12 12 -12 26 -20', 2.4);
      for (const [x, y] of [[-20, -3], [0, -2], [20, -3], [-11, 11], [11, 11], [0, 25]]) oval(g, x, y, 1.8, 3.2);
    });
  },
  candy(g) {
    g.save(); g.rotate(-0.5);
    oval(g, 0, 0, 23, 17);
    path(g, 'M-20 0L-46 -17C-40 -6 -40 6 -46 17Z');
    path(g, 'M20 0L46 -17C40 -6 40 6 46 17Z');
    cut(g, () => line(g, 'M-8 -15C-14 -5 -14 5 -8 15M4 -16C-2 -6 -2 6 4 16M15 -12C11 -4 11 4 15 12M-23 -4V4M23 -4V4', 2.6));
    g.restore();
  },
  spring(g) {
    circle(g, 0, 0, 38);
    cut(g, () => { text(g, '春', 52, 2); g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 33.5, 0, TAU); g.stroke(); });
  },
  swirl(g) {
    g.lineWidth = 6;
    g.beginPath();
    for (let i = 0; i <= 60; i++) { const a = (i / 60) * TAU * 1.9, r = 3 + i * 0.42; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.stroke();
  },
  bead(g) {
    circle(g, 0, 0, 30);
    cut(g, () => line(g, 'M-20 -3A20 20 0 0 1 -3 -20', 4));
  },
};

export const ICONS = Object.keys(DRAW);

/** Draw one icon centred on (x, y), `size` px wide. */
export function drawIcon(g, name, x, y, size, color = '#fff') {
  g.save();
  g.translate(x, y);
  g.scale(size / 104, size / 104);
  g.fillStyle = g.strokeStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  DRAW[name](g);
  g.restore();
}

/** All icons in white on one square canvas, `grid` × `grid` cells, row by row from the top. */
export const ATLAS_GRID = 5;
export function iconAtlas(cell = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = cell * ATLAS_GRID;
  const g = c.getContext('2d');
  ICONS.forEach((name, i) => drawIcon(g, name, ((i % ATLAS_GRID) + 0.5) * cell, (Math.floor(i / ATLAS_GRID) + 0.5) * cell, cell * 0.96));
  return c;
}
