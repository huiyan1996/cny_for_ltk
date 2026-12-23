<script setup>
/** Submit page background: the poster sky with paper-cut icons and confetti drifting down (2D canvas). */
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { isLowSpec } from '../perf.js';
import { ICONS, drawIcon, brushFontReady } from '../festive/icons.js';

const PAPER = ['#d2302c', '#e0562c', '#e6a52e', '#b9201f', '#fff3e2'];
const ICON_PX = 96;
const canvas = ref(null);
let raf = 0, last = 0, items = [], sprites = [], ctx, w, h, stopped = false;

/** Every icon once on its own small canvas: the holes in the icons need an empty background. */
function makeSprites() {
  sprites = ICONS.map((name) => {
    const c = document.createElement('canvas');
    c.width = c.height = ICON_PX * 2;
    drawIcon(c.getContext('2d'), name, ICON_PX, ICON_PX, ICON_PX * 2, '#d2302c');
    return c;
  });
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio, 2);
  w = window.innerWidth; h = window.innerHeight;
  canvas.value.width = w * dpr; canvas.value.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const area = isLowSpec.value ? 2.4 : 1;
  const icons = Math.round((w * h) / (42000 * area)), scraps = Math.round((w * h) / (26000 * area));
  items = Array.from({ length: icons + scraps }, (_, i) => ({
    icon: i < icons ? i % ICONS.length : -1,
    color: PAPER[i % PAPER.length],
    x: Math.random() * w, y: Math.random() * h,
    size: i < icons ? 26 + Math.random() * 34 : 5 + Math.random() * 6,
    speed: 9 + Math.random() * 20, phase: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.6,
  }));
}

function frame(t) {
  raf = requestAnimationFrame(frame);
  if (isLowSpec.value && t - last < 1000 / 30 - 4) return; // 30 fps cap
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  ctx.clearRect(0, 0, w, h);
  for (const f of items) {
    f.y += f.speed * dt;
    if (f.y > h + 40) { f.y = -40; f.x = Math.random() * w; }
    ctx.save();
    ctx.translate(f.x + Math.sin(t / 1600 + f.phase) * 14, f.y);
    if (f.icon >= 0) {
      ctx.globalAlpha = 0.6;
      ctx.rotate(Math.sin(t / 2200 + f.phase) * 0.35);
      ctx.drawImage(sprites[f.icon], -f.size / 2, -f.size / 2, f.size, f.size);
    } else {
      ctx.globalAlpha = 0.8;
      ctx.rotate(f.phase + (t / 1000) * f.spin);
      ctx.scale(1, Math.max(0.15, Math.abs(Math.cos(t / 700 + f.phase)))); // fluttering
      ctx.fillStyle = f.color;
      ctx.fillRect(-f.size / 2, -f.size * 0.8, f.size, f.size * 1.6);
    }
    ctx.restore();
  }
}

onMounted(async () => {
  ctx = canvas.value.getContext('2d');
  await brushFontReady();
  if (stopped) return;
  makeSprites();
  resize();
  window.addEventListener('resize', resize);
  raf = requestAnimationFrame(frame);
});
watch(isLowSpec, () => sprites.length && resize());
onBeforeUnmount(() => {
  stopped = true;
  cancelAnimationFrame(raf);
  window.removeEventListener('resize', resize);
});
</script>

<template>
  <div class="festive-bg" aria-hidden="true"><canvas ref="canvas" /></div>
</template>

<style scoped>
.festive-bg { position: fixed; inset: 0; z-index: 0; overflow: hidden; background: linear-gradient(#fef6ee, #f6dcc9 34%, #efa370 66%, #d94a2a); }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
</style>
