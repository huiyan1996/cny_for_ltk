<script>
// the firecrackers burn once per visit; coming back from another page goes straight to the firework
let introSeen = false;
</script>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, shallowRef, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.js';
import { fetchWishes } from '../api/wishes.js';
import { PREVIEW_ONLY } from '../constants.js';
import { isLowSpec, reportFps, resetFpsMonitor } from '../perf.js';
import { sfx, sfxOn } from '../sfx.js';
import GesturePanel from '../components/GesturePanel.vue';
import WishModal from '../components/WishModal.vue';
import { focusLayout } from '../three/focusLayout.js';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

const sceneEl = ref(null);
const scene = shallowRef(null);
const sceneError = ref(false);
const wishes = ref([]);
const loading = ref(true);
const introOpen = ref(true);
const demo = ref(false);
const currentIndex = ref(-1);
const scattered = ref(false);
const day = ref(false); // false while it is still night (firecrackers), true once the firework went off
const hover = ref(null);
const cameraOn = ref(false);
const toast = ref(null);
const hintDim = ref(false);

const focused = computed(() => currentIndex.value >= 0);
const currentWish = computed(() => wishes.value[currentIndex.value] || null);
const gestureMode = computed(() => (focused.value ? 'modal' : 'browse'));
const hoverWish = computed(() => (hover.value ? wishes.value[hover.value.index] : null));
const coarse = window.matchMedia('(pointer: coarse)').matches;
const hintKey = computed(() => (focused.value ? 'focus' : coarse ? 'touch' : scattered.value ? 'orbit' : 'tree'));
const statusText = computed(() => {
  const n = String(wishes.value.length).padStart(2, '0');
  if (focused.value) return `WISH ${String(currentIndex.value + 1).padStart(2, '0')} / ${n}`;
  return `${scattered.value ? 'ORBIT' : 'FIREWORK'} / ${n} WISHES`;
});

/* -------------------------------------------------- focus / scatter */
function openWish(i) {
  if (i < 0 || i >= wishes.value.length) return;
  if (i !== currentIndex.value) sfx.open();
  currentIndex.value = i;
  hover.value = null;
  scene.value?.focus(i);
}
function closeWish() {
  if (!focused.value) return;
  sfx.close();
  currentIndex.value = -1;
  scene.value?.clearFocus();
  if (route.query.wish) router.replace({ query: {} });
}
const modalRef = ref(null);
const viewport = ref({ w: window.innerWidth, h: window.innerHeight });
const onResize = () => (viewport.value = { w: window.innerWidth, h: window.innerHeight });
const letterAnchor = computed(() => focusLayout(viewport.value.w, viewport.value.h));

// soft out-of-focus lights behind a focused wish (fixed pattern, so it never jumps)
const BOKEH_COLORS = ['255,196,110', '255,140,80', '255,110,90', '255,226,180', '240,170,70'];
const bokeh = Array.from({ length: 22 }, (_, i) => {
  const r = (n) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  const side = i % 2 ? 1 : -1;
  const x = 50 + side * (14 + r(1) * 36);   // mostly towards the sides
  return {
    left: x + '%', top: 6 + r(2) * 88 + '%',
    size: Math.round(24 + r(3) ** 2 * 150) + 'px',
    color: BOKEH_COLORS[i % BOKEH_COLORS.length],
    alpha: (0.16 + r(4) * 0.3).toFixed(2),
    delay: -(r(5) * 14).toFixed(1) + 's',
    dur: (10 + r(6) * 10).toFixed(1) + 's',
  };
});
const slideDir = ref('next');
function step(delta) {
  const n = wishes.value.length;
  if (!focused.value || n < 2) return;
  slideDir.value = delta > 0 ? 'next' : 'prev';
  openWish((currentIndex.value + delta + n) % n);
}
function setScattered(on) {
  if (on !== scattered.value) sfx.scatter(on);
  scattered.value = on;
  scene.value?.setScattered(on);
  if (on) closeWish();
}
/** Click on empty space / Space: during the opening it skips ahead, afterwards it scatters or gathers. */
function toggleScatter() {
  if (scene.value?.introActive) return scene.value.hurryIntro();
  setScattered(!scattered.value);
}

/* -------------------------------------------------- toasts, hints */
let toastTimer = 0;
function showToast(text, kind = 'info') {
  toast.value = { text, kind, id: Date.now() };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), kind === 'warn' ? 2600 : 1400);
}
let hintTimer = 0;
function wakeHint() {
  hintDim.value = false;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => (hintDim.value = true), 9000);
}
watch(hintKey, wakeHint);

/* -------------------------------------------------- gestures */
// with a letter open the index finger drives an on-screen cursor (client px) and a pinch clicks
const fingerCursor = ref(null);
const cursorClick = ref(0); // bumps on every pinch-click (restarts the ripple) // { x, y, target: bool, pressing: bool } | null
const CLICKABLE = 'button:not(:disabled), a[href], [role="button"], label';
function clickableAt(x, y) {
  return document.elementFromPoint(x, y)?.closest(CLICKABLE) || null;
}
function onGestureAim(p) {
  scene.value?.setAim(p && !focused.value ? { x: p.x, y: p.y } : null, { freeze: !!p?.freeze });
  if (!p || !focused.value) { fingerCursor.value = null; return; }
  const x = ((p.x + 1) / 2) * innerWidth, y = ((1 - p.y) / 2) * innerHeight;
  fingerCursor.value = { x, y, target: !!clickableAt(x, y), pressing: !!p.freeze };
}
function onGestureSpin(impulse) {
  if (!focused.value) scene.value?.addSpin(impulse);
}
function onGesturePinch() {
  if (focused.value) {
    const c = fingerCursor.value;
    const el = c && clickableAt(c.x, c.y);
    if (el) { el.click(); cursorClick.value++; }
    return;
  }
  const idx = scene.value?.openLocked() ?? -1; // opens through onItemClick
  if (idx >= 0) showToast(t('gesture.fired.pinch'));
  else showToast(t('home.noTarget'), 'warn');
}
function onGestureFist() {
  if (focused.value) {
    showToast(t('gesture.fired.fist'));
    closeWish();
  } else if (scattered.value) {
    showToast(t('gesture.fired.gather'));
    setScattered(false);
  }
}
function onGestureScatter() {
  if (focused.value || scattered.value) return;
  showToast(t('gesture.fired.scatter'));
  setScattered(true);
}
function onGestureGather() {
  if (!scattered.value) return;
  showToast(t('gesture.fired.gather'));
  setScattered(false);
}
function onCameraChange(on) {
  cameraOn.value = on;
  if (!on) fingerCursor.value = null;
  if (!on) scene.value?.releaseAim();
}

/* -------------------------------------------------- keyboard */
function onKey(e) {
  if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (introOpen.value) {
    if (!loading.value && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); dismissIntro(); }
    return;
  }
  if (e.key === 'Escape') closeWish();
  else if (e.key === 'ArrowRight') { if (!modalRef.value?.turn(1)) step(1); }
  else if (e.key === 'ArrowLeft') { if (!modalRef.value?.turn(-1)) step(-1); }
  else if (e.key === ' ' && (e.target === document.body || e.target === sceneEl.value)) {
    e.preventDefault();
    if (focused.value) closeWish();
    else toggleScatter();
  }
}

/* -------------------------------------------------- data + opening */
let introTimer = 0;
let focusTimer = 0;
async function load() {
  loading.value = true;
  const res = await fetchWishes();
  wishes.value = res.wishes;
  demo.value = res.demo;
  loading.value = false;
  scene.value?.setWishes(wishes.value);
  await nextTick();
  // first visit: wait for the visitor to light the fuse (that click also allows the sound effects)
  if (introSeen || route.query.wish) introTimer = setTimeout(dismissIntro, 300);
}

function dismissIntro() {
  if (!introOpen.value || loading.value) return;
  clearTimeout(introTimer);
  introOpen.value = false;
  sfx.unlock();
  scene.value?.playOpening(introSeen || route.query.wish ? 'launch' : 'full');
  introSeen = true;
  wakeHint();
  focusFromQuery(3600);
}

function focusFromQuery(delay = 0) {
  const id = route.query.wish;
  if (!id) return;
  const idx = wishes.value.findIndex((w) => w._id === id);
  if (idx >= 0) focusTimer = setTimeout(() => openWish(idx), delay); // let the firework open first
  else showToast(t('home.notFound'), 'warn');
}

watch(() => route.query.wish, (id) => id && !introOpen.value && focusFromQuery());
watch(isLowSpec, (low) => scene.value?.setLowSpec(low));
watch(focused, (f) => document.body.classList.toggle('letter-open', f));
watch(day, (d) => document.body.classList.toggle('sky-night', !d), { immediate: true });

onMounted(async () => {
  try {
    const { FestiveScene } = await import('../three/FestiveScene.js');
    scene.value = new FestiveScene(sceneEl.value, {
      onItemClick: (i) => (currentIndex.value === i ? closeWish() : openWish(i)),
      onBackgroundClick: () => (focused.value ? closeWish() : toggleScatter()),
      onHover: (info) => (hover.value = focused.value ? null : info),
      onSky: (d) => (day.value = d),
      onFps: (fps) => {
        if (reportFps(fps)) showToast(t('perf.switched'), 'warn');
      },
    }, { lowSpec: isLowSpec.value });
    if (import.meta.env.DEV) window.__scene = { scene: scene.value, openWish, setScattered, gesture: { aim: onGestureAim, pinch: onGesturePinch } };
  } catch (e) {
    console.error('[scene] WebGL unavailable', e);
    sceneError.value = true;
    day.value = true;
  }
  resetFpsMonitor();
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  load();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', onResize);
  clearTimeout(toastTimer);
  clearTimeout(hintTimer);
  clearTimeout(introTimer);
  clearTimeout(focusTimer);
  document.body.classList.remove('letter-open', 'sky-night');
  scene.value?.dispose();
  scene.value = null;
});
</script>

<template>
  <main class="firework-view" :class="{ focused, ready: !introOpen && day }">
    <div ref="sceneEl" class="scene" tabindex="-1" :aria-label="t('brand')" />
    <p v-if="sceneError" class="scene-note">WebGL is not available on this device.</p>
    <div class="scrim" aria-hidden="true" />
    <div class="bokeh" aria-hidden="true">
      <span class="halo" />
      <i
        v-for="(b, i) in bokeh"
        :key="i"
        :style="{ left: b.left, top: b.top, width: b.size, height: b.size, '--c': b.color, '--a': b.alpha, animationDelay: b.delay, animationDuration: b.dur }"
      />
    </div>

    <!-- intro veil: shown while loading, lighting the fuse starts the firecrackers -->
    <Transition name="intro">
      <div v-if="introOpen" class="intro" @click="dismissIntro">
        <div class="intro-inner">
          <div class="kicker">{{ t('home.kicker') }}</div>
          <h1><span>{{ t('home.introA') }}</span><em>{{ t('home.introB') }}</em></h1>
          <div class="orn" />
          <p class="intro-text">{{ loading ? t('home.loading') : t('home.introText') }}</p>
          <button type="button" class="light" :class="{ waiting: loading }" :disabled="loading" @click.stop="dismissIntro">🧨 {{ t('home.light') }}</button>
        </div>
      </div>
    </Transition>

    <div class="ui">
      <!-- bottom-left: count, state toggle, call to action -->
      <section class="dock">
        <p class="count">
          <template v-if="wishes.length">
            {{ t('home.count', { n: wishes.length }) }}
          </template>
          <template v-else-if="!loading">{{ t('home.empty') }}</template>
        </p>
        <p v-if="demo" class="demo">⚠️ {{ t('home.demo') }}</p>
        <div class="dock-actions">
          <button type="button" class="pill" :class="{ active: scattered }" :aria-pressed="scattered" @click.stop="toggleScatter">
            {{ scattered ? t('home.gather') : t('home.scatter') }}
          </button>
          <button type="button" class="pill icon" :aria-pressed="sfxOn" :title="sfxOn ? t('home.sfxOn') : t('home.sfxOff')" @click.stop="sfxOn = !sfxOn">
            {{ sfxOn ? '🔊' : '🔇' }}
          </button>
          <RouterLink v-if="!PREVIEW_ONLY" to="/submit" class="pill primary">{{ t('home.makeWish') }}</RouterLink>
        </div>
        <div class="status">{{ statusText }}</div>
      </section>

      <div class="hint" :class="{ dim: hintDim || focused }">
        <template v-for="(h, i) in t('home.hint.' + hintKey)" :key="hintKey + i">
          <b v-if="i">·</b><span>{{ h }}</span>
        </template>
      </div>
    </div>

    <!-- lock label: follows the polaroid the brush is locked onto -->
    <div v-if="hoverWish && !focused" class="lock-tag" :style="{ left: hover.x + 'px', top: hover.y + 'px' }">
      <i>✦ {{ t('home.lockTag') }}</i>
      <b>{{ hoverWish.nickname }}</b>
      <small>NO. {{ String(hover.index + 1).padStart(2, '0') }}</small>
    </div>

    <Transition name="toast">
      <div v-if="toast" :key="toast.id" class="toast" :class="toast.kind">{{ toast.text }}</div>
    </Transition>

    <WishModal
      ref="modalRef"
      :wish="currentWish"
      :direction="slideDir"
      :anchor="letterAnchor"
      :gesture-active="cameraOn"
      :pointer="fingerCursor"
      :index="currentIndex"
      :total="wishes.length"
      @close="closeWish"
      @next="step(1)"
      @prev="step(-1)"
    />

    <!-- gesture finger cursor (letter open) -->
    <div
      v-if="fingerCursor && focused"
      class="finger-cursor"
      :class="{ target: fingerCursor.target, pressing: fingerCursor.pressing }"
      :style="{ transform: `translate(${fingerCursor.x}px, ${fingerCursor.y}px)` }"
      aria-hidden="true"
    >
      <i :key="cursorClick" class="ripple" :class="{ go: cursorClick }" />
    </div>

    <GesturePanel
      :mode="gestureMode"
      :auto-collapse="focused"
      @aim="onGestureAim"
      @spin="onGestureSpin"
      @pinch="onGesturePinch"
      @fist="onGestureFist"
      @scatter="onGestureScatter"
      @gather="onGestureGather"
      @active-change="onCameraChange"
    />
  </main>
</template>

<style scoped>
.firework-view { position: fixed; inset: 0; background: var(--bg); }
.finger-cursor {
  position: fixed; left: 0; top: 0; z-index: 60; width: 0; height: 0; pointer-events: none;
  will-change: transform; transition: transform 60ms linear;
}
.finger-cursor::before { /* ring */
  content: ''; position: absolute; left: -13px; top: -13px; width: 26px; height: 26px; border-radius: 50%;
  border: 2px solid rgba(245, 215, 142, .95); background: rgba(245, 215, 142, .12);
  box-shadow: 0 0 14px rgba(245, 215, 142, .55), 0 0 0 1px rgba(0, 0, 0, .25);
  transition: transform .18s ease, background .18s ease;
}
.finger-cursor::after { /* dot */
  content: ''; position: absolute; left: -3px; top: -3px; width: 6px; height: 6px; border-radius: 50%; background: #fff6dd;
}
.finger-cursor.target::before { transform: scale(1.35); background: rgba(245, 215, 142, .28); }
.finger-cursor.pressing::before { transform: scale(.8); }
.finger-cursor .ripple { position: absolute; left: -13px; top: -13px; width: 26px; height: 26px; border-radius: 50%; border: 2px solid #f5d78e; opacity: 0; }
.finger-cursor .ripple.go { animation: cursor-ripple .5s ease-out; }
@keyframes cursor-ripple { from { opacity: .9; transform: scale(.8); } to { opacity: 0; transform: scale(2.4); } }
.scene { position: absolute; inset: 0; cursor: grab; outline: none; }
.scene:active { cursor: grabbing; }
.scene-note { position: fixed; bottom: 64px; left: 50%; transform: translateX(-50%); z-index: 6; color: var(--text-dim); font-size: 13px; }
.scrim {
  position: fixed; inset: 0; pointer-events: none; opacity: 0; transition: opacity .9s ease;
  background: radial-gradient(ellipse at 50% 46%, rgba(60, 6, 8, 0) 24%, rgba(60, 6, 8, .5));
}
.focused .scrim { opacity: 1; }

/* ---------- focus backdrop: drifting bokeh + a warm halo behind the photo and letter */
.bokeh { position: fixed; inset: 0; pointer-events: none; overflow: hidden; opacity: 0; transition: opacity 1.2s ease; }
.focused .bokeh { opacity: 1; }
.bokeh .halo {
  position: absolute; left: 50%; top: 52%; width: min(1100px, 90vw); height: 80vh; transform: translate(-50%, -50%);
  background: radial-gradient(ellipse at center, rgba(245, 215, 142, .12), rgba(255, 120, 70, .05) 45%, transparent 70%);
  animation: halo 7s ease-in-out infinite alternate;
}
.bokeh i {
  position: absolute; border-radius: 50%; transform: translate(-50%, -50%);
  background: radial-gradient(circle at 50% 50%, rgba(var(--c), var(--a)) 0%, rgba(var(--c), calc(var(--a) * .55)) 45%, rgba(var(--c), 0) 70%);
  box-shadow: inset 0 0 0 1px rgba(var(--c), calc(var(--a) * .35));
  animation: bokeh-drift ease-in-out infinite alternate;
}
@keyframes bokeh-drift {
  0% { transform: translate(-50%, -50%) scale(.9); opacity: .55; }
  50% { opacity: 1; }
  100% { transform: translate(calc(-50% + 18px), calc(-50% - 34px)) scale(1.08); opacity: .7; }
}
@keyframes halo { to { opacity: .7; transform: translate(-50%, -50%) scale(1.06); } }
@media (prefers-reduced-motion: reduce) { .bokeh i, .bokeh .halo { animation: none; } }

/* ---------- intro */
.intro {
  position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; cursor: pointer;
  background: radial-gradient(ellipse at 50% 46%, rgba(245, 215, 142, .08), transparent 40%), rgba(26, 7, 10, .74);
  backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
}
.intro-inner { width: min(860px, 92vw); text-align: center; }
.intro-inner > * { opacity: 0; transform: translateY(12px); animation: rise 1.15s var(--ease) forwards; }
.kicker { font-size: 11px; letter-spacing: .24em; color: #f5cf86; margin-bottom: 24px; animation-delay: .1s !important; }
h1 {
  margin: 0; font-family: var(--serif); font-weight: 400; display: flex; flex-direction: column; align-items: center;
  font-size: clamp(42px, 7.6vw, 92px); line-height: 1.1; letter-spacing: -.03em; color: #fff8e8; animation-delay: .25s !important;
}
h1 em { font-style: normal; color: #f5cf86; }
h1:lang(en) { font-size: clamp(30px, 5.4vw, 72px); letter-spacing: -.02em; } /* longer English lines stay on one line each */
.orn { width: 36px; height: 1px; background: rgba(245, 215, 142, .38); margin: 30px auto 0; animation-delay: .5s !important; }
.intro-text { max-width: 520px; margin: 24px auto 0; font-size: clamp(14px, 1.3vw, 17px); line-height: 1.9; color: rgba(255, 240, 222, .86); letter-spacing: .03em; animation-delay: .65s !important; }
.light {
  margin-top: 30px; padding: 13px 30px; border-radius: 999px; border: 1px solid #f5cf86; color: #fff6e8; font-size: 16px; letter-spacing: .08em;
  background: linear-gradient(115deg, #d9402f, #a81a18); box-shadow: 0 0 34px rgba(255, 110, 50, .45); animation-delay: .85s !important; transition: box-shadow .25s, background .25s;
}
.light:hover { background: linear-gradient(115deg, #e6503c, #bb221e); box-shadow: 0 0 46px rgba(255, 140, 60, .7); }
.light:focus-visible { outline: 2px solid #fff6e8; outline-offset: 3px; }
.light.waiting { visibility: hidden; }
@keyframes rise { to { opacity: 1; transform: none; } }
.intro-leave-active { transition: opacity .9s ease; pointer-events: none; }
.intro-leave-to { opacity: 0; }

/* ---------- overlay UI */
.ui { position: fixed; inset: 0; pointer-events: none; z-index: 20; opacity: 0; transition: opacity 1.4s ease .45s; }
.ready .ui { opacity: 1; }
.dock { position: absolute; left: 28px; bottom: 22px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; max-width: 380px; transition: opacity .6s ease; }
.focused .dock { opacity: 0; pointer-events: none; }
.count { margin: 0; font-family: var(--serif); font-size: 17px; color: #fff6e8; letter-spacing: .04em; }
.count small { font-family: var(--font); font-size: 12px; color: var(--text-dim); letter-spacing: .02em; }
.demo { margin: 0; font-size: 12px; color: #ffedd2; }
.count, .demo { text-shadow: 0 1px 8px rgba(130, 25, 10, .75), 0 0 2px rgba(130, 25, 10, .7); }
.dock-actions { display: flex; gap: 2px; padding: 4px; border-radius: 999px; background: var(--glass); border: 1px solid var(--line); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); box-shadow: 0 10px 28px rgba(110, 20, 10, .28); pointer-events: auto; }
.pill {
  border: 1px solid transparent; background: transparent; color: #7d1a17; border-radius: 999px;
  padding: 9px 16px; font-size: 12.5px; letter-spacing: .05em; transition: all .28s var(--ease); white-space: nowrap; text-decoration: none;
}
.pill:hover { color: #8e1511; background: rgba(190, 40, 30, .1); }
.pill.active { color: #a81d18; background: rgba(190, 40, 30, .14); border-color: rgba(190, 40, 30, .4); }
.pill.icon { padding: 9px 11px; }
.pill.primary { color: #fff6e8; font-weight: 650; background: linear-gradient(115deg, #d9402f, #b3201c); border-color: #c93628; box-shadow: inset 0 1px rgba(255, 243, 205, .4); }
.pill.primary:hover { color: #fff6e8; background: #c62f24; }
.status { display: flex; align-items: center; gap: 10px; font-size: 10px; letter-spacing: .16em; color: rgba(255, 244, 228, .85); font-variant-numeric: tabular-nums; }
.status::before { content: ''; width: 18px; height: 1px; background: currentColor; }
.hint {
  position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); display: flex; gap: 12px; align-items: center;
  font-size: 11px; letter-spacing: .06em; color: rgba(255, 246, 232, .95); text-shadow: 0 1px 6px rgba(130, 25, 10, .6); white-space: nowrap; transition: opacity 1.5s ease;
}
.hint b { font-weight: 400; color: #ffdf9e; }
.hint.dim { opacity: 0; }

.lock-tag {
  position: absolute; z-index: 25; transform: translate(-50%, -100%); padding: 6px 12px 6px 10px; border-radius: 10px;
  display: flex; gap: 8px; align-items: baseline; pointer-events: none; white-space: nowrap;
  color: #fff1dc; background: rgba(140, 24, 20, .94); border: 1px solid rgba(245, 215, 142, .55);
  box-shadow: 0 0 18px rgba(245, 215, 142, .22), inset 0 0 12px rgba(245, 215, 142, .08);
  animation: tag-in .25s var(--ease);
}
.lock-tag i { font-style: normal; font-size: 10px; letter-spacing: .16em; color: #f9cf85; text-transform: uppercase; }
.lock-tag b { font-weight: 600; font-size: 13px; }
.lock-tag small { font-size: 10.5px; letter-spacing: .08em; color: rgba(245, 215, 142, .7); }
@keyframes tag-in { from { opacity: 0; transform: translate(-50%, -80%); } }

.toast {
  position: fixed; z-index: 55; left: 50%; top: 82px; transform: translateX(-50%); padding: 10px 18px; border-radius: 999px;
  border: 1px solid rgba(245, 215, 142, .5); background: rgba(140, 24, 20, .94); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
  color: #fff1dc; font-size: 13px; letter-spacing: .03em; box-shadow: 0 8px 26px rgba(90, 15, 8, .35);
}
.toast.warn { color: #ffd9a0; }
.toast-enter-active, .toast-leave-active { transition: all .35s var(--ease); }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translate(-50%, -8px); }

@keyframes spin { to { transform: rotate(360deg); } }

html.low-spec .dock-actions, html.low-spec .intro, html.low-spec .toast { backdrop-filter: none; -webkit-backdrop-filter: none; }

@media (max-width: 720px) {
  .dock { left: 12px; right: 12px; bottom: 66px; max-width: none; gap: 6px; }
  .count { font-size: 14px; }
  .demo { font-size: 11px; }
  .status, .hint { display: none; }
}
</style>
