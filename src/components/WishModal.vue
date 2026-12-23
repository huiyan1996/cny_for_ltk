<script setup>
/**
 * Wish card, presented as a letter.
 *
 *  - Opening: an envelope drops in, the wax-sealed flap swings open, the letter slides out and
 *    unfolds into the card (~1.5 s; click / tap / any key skips; off for prefers-reduced-motion).
 *  - Language follows the UI locale by default; per-card buttons switch between
 *    original / 中文 / English / ไทย. Prev / next wish slide sideways.
 *  - Long letters scroll inside a fixed sheet: 2 s after the letter appears it starts scrolling
 *    by itself, slowly. It pauses while the mouse (or the gesture finger cursor, `pointer`) is over
 *    the letter or a finger is touching it, and carries on a moment after it leaves.
 *  - Wish text is rendered ONLY via {{ }} interpolation (auto-escaped, no v-html).
 */
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue';
import { useI18n } from '../i18n/index.js';
import OrnamentIcon from './OrnamentIcon.vue';
import { ORNAMENT_COLORS } from '../constants.js';
import { focusLayout } from '../three/focusLayout.js';

const props = defineProps({
  wish: { type: Object, default: null },
  index: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  direction: { type: String, default: 'next' },
  gestureActive: { type: Boolean, default: false },
  /** wide screens: { letterLeft, letterW } from focusLayout, so the letter sits beside the photo */
  anchor: { type: Object, default: null },
  /** gesture finger cursor in client px ({ x, y }) or null: over the letter it pauses auto-scroll */
  pointer: { type: Object, default: null },
});
const emit = defineEmits(['close', 'prev', 'next']);
const { t, locale } = useI18n();

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const cardLang = ref(locale.value);
watch(locale, (l) => (cardLang.value = l));

const langOptions = computed(() => [
  { code: 'original', label: t('card.original') },
  { code: 'zh', label: '中文' },
  { code: 'en', label: 'English' },
  { code: 'th', label: 'ไทย' },
]);

const text = computed(() => {
  const c = props.wish?.content || {};
  return c[cardLang.value] || c.original || '';
});

const dateText = computed(() => {
  if (!props.wish?.createdAt) return '';
  const tag = { zh: 'zh-CN', en: 'en-US', th: 'th-TH' }[locale.value];
  return new Date(props.wish.createdAt).toLocaleString(tag, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
});

// postmark on the stamp: "DEC 15" / "12月15日" / "15 ธ.ค."
const postmark = computed(() => {
  if (!props.wish?.createdAt) return '';
  const tag = { zh: 'zh-CN', en: 'en-US', th: 'th-TH' }[locale.value];
  return new Date(props.wish.createdAt).toLocaleDateString(tag, { month: 'short', day: 'numeric' }).toUpperCase();
});

const accent = computed(() => ORNAMENT_COLORS[props.wish?.ornamentType] || '#c9352a');

/* ---------------------------------------------------------- envelope opening */
// phase: 'envelope' (animation playing) | 'open' (letter card shown)
const phase = ref('open');
const envStep = ref(0); // 0 = dropping in, 1 = flap open, 2 = letter rising
const unfolding = ref(false); // first card entrance uses the "unfold" transition
let envTimers = [];

function clearEnvTimers() {
  envTimers.forEach(clearTimeout);
  envTimers = [];
}
function playEnvelope() {
  clearEnvTimers();
  if (reduceMotion.matches) {
    phase.value = 'open';
    return;
  }
  phase.value = 'envelope';
  envStep.value = 0;
  unfolding.value = true;
  envTimers.push(setTimeout(() => (envStep.value = 1), 520));
  envTimers.push(setTimeout(() => (envStep.value = 2), 980));
  envTimers.push(setTimeout(finishEnvelope, 1580));
}
function finishEnvelope() {
  if (phase.value !== 'envelope') return;
  clearEnvTimers();
  phase.value = 'open';
}

watch(
  () => props.wish,
  (w, old) => {
    if (w && !old) playEnvelope(); // modal opening — not when switching to the next / previous wish
    if (!w) { clearEnvTimers(); phase.value = 'open'; }
  },
  { immediate: true }
);

const cardTransition = computed(() =>
  unfolding.value ? 'unfold' : props.direction === 'next' ? 'slide-next' : 'slide-prev'
);

/* ---------------------------------------------------------- sheet size + auto-scroll */
const START_DELAY = 2000;  // ms after the letter appears (or its text changes)
const RESUME_DELAY = 1200; // ms after the mouse / finger leaves
const LINES_PER_SEC = 0.4; // reading pace
const letterEl = ref(null);
const viewport = ref(null);
const flow = ref(null);
const sheetH = ref(0);       // fixed height of the writing area (whole lines)
const scrollable = ref(false);
const atEnd = ref(false);
const atTop = ref(true);
let lastWidth = 0;
let seq = 0;

async function measure() {
  const my = ++seq;
  sheetH.value = 0;
  scrollable.value = false;
  await nextTick();
  const vp = viewport.value, el = flow.value;
  if (!vp || !el || my !== seq) return;
  lastWidth = vp.clientWidth;
  const lineH = parseFloat(getComputedStyle(el).lineHeight) || 30;
  // whole lines only; on wide screens as many as the window height comfortably allows
  const sheet = !focusLayout(innerWidth, innerHeight); // phones: the letter is a bottom sheet under a small photo
  const lines = sheet
    ? Math.max(5, Math.min(16, Math.floor((innerHeight * 0.57 - 175) / lineH)))
    : Math.max(6, Math.min(12, Math.floor((innerHeight * 0.78 - 190) / lineH)));
  const maxH = Math.ceil(lineH * lines) + 1;
  const overflow = el.scrollHeight > maxH + 2;
  // phones: a short letter still gets a full sheet of ruled lines
  if (overflow || sheet) sheetH.value = maxH;
  scrollable.value = overflow;
  restartScroll();
}

/* auto-scroll: a single rAF loop while the letter is open */
let raf = 0, lastT = 0, pos = 0, resumeAt = 0;
const hovered = ref(false);  // real mouse over the letter
let touching = false;
function restartScroll() {
  pos = 0;
  if (viewport.value) viewport.value.scrollTop = 0;
  atTop.value = true;
  atEnd.value = !scrollable.value;
  resumeAt = performance.now() + START_DELAY;
}
function fingerInside() {
  const p = props.pointer, el = letterEl.value;
  if (!p || !el) return false;
  const r = el.getBoundingClientRect();
  return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
}
function tick(t) {
  raf = requestAnimationFrame(tick);
  const dt = Math.min(0.1, (t - (lastT || t)) / 1000);
  lastT = t;
  const vp = viewport.value;
  if (!vp || !scrollable.value || phase.value !== 'open') return;
  if (Math.abs(vp.scrollTop - pos) > 1.5) pos = vp.scrollTop; // the reader scrolled by hand
  const max = vp.scrollHeight - vp.clientHeight;
  atTop.value = vp.scrollTop < 2;
  atEnd.value = vp.scrollTop >= max - 2;
  if (hovered.value || touching || fingerInside()) { resumeAt = Math.max(resumeAt, t + RESUME_DELAY); return; }
  if (t < resumeAt || atEnd.value || reduceMotion.matches) return;
  const lineH = parseFloat(getComputedStyle(flow.value).lineHeight) || 25;
  pos = Math.min(max, pos + lineH * LINES_PER_SEC * dt);
  vp.scrollTop = pos;
}
watch(() => !!props.wish, (open) => {
  cancelAnimationFrame(raf);
  if (open) { lastT = 0; raf = requestAnimationFrame(tick); }
}, { immediate: true });

const onPointerEnter = (e) => { if (e.pointerType === 'mouse') hovered.value = true; };
const onPointerLeave = (e) => { if (e.pointerType === 'mouse') hovered.value = false; };

/** Arrow keys / swipes: while the envelope is still opening they just skip it. Returns false otherwise
 *  (the caller then switches to the previous / next wish). */
function turn() {
  if (phase.value === 'envelope') { finishEnvelope(); return true; }
  return false;
}
defineExpose({ turn });

watch(text, measure);
const ro = new ResizeObserver(() => {
  if (viewport.value && Math.abs(viewport.value.clientWidth - lastWidth) > 1) measure();
});
watch(viewport, (el, old) => {
  if (old) ro.unobserve(old);
  if (el) { ro.observe(el); measure(); }
});
document.fonts?.ready.then(() => measure());
onBeforeUnmount(() => { ro.disconnect(); clearEnvTimers(); cancelAnimationFrame(raf); });

// touch swipe on the card itself
// (touching the letter also pauses auto-scroll; it resumes a moment after the finger lifts)
let touchX = null, touchY = null;
const onTouchStart = (e) => { touching = true; touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; };
const onTouchEnd = (e) => {
  touching = false;
  resumeAt = performance.now() + RESUME_DELAY;
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
  touchX = null;
  if (Math.abs(dy) > Math.abs(dx)) return; // a vertical drag scrolls the letter
  if (dx < -50) { if (!turn()) emit('next'); }
  else if (dx > 50) { if (!turn()) emit('prev'); }
};
</script>

<template>
  <Transition name="modal">
    <div
      v-if="wish"
      class="wish-modal"
      role="dialog"
      aria-modal="true"
      :style="[{ '--accent': accent }, anchor ? { left: anchor.letterLeft + 'px', right: 'auto', width: anchor.letterW + 'px' } : null]"
      @touchstart.passive="onTouchStart"
      @touchend="onTouchEnd"
      @touchcancel="onTouchEnd"
    >
      <!-- ===== envelope opening animation ===== -->
      <div v-if="phase === 'envelope'" class="env-stage" :title="t('card.skip')" @click="finishEnvelope">
        <div class="envelope" :class="['s' + envStep]">
          <div class="env-back" />
          <div class="env-letter">
            <p>{{ t('card.from', { name: wish.nickname }) }}</p>
            <i /><i /><i />
          </div>
          <div class="env-pocket" />
          <div class="env-flap" />
          <div class="env-seal"><OrnamentIcon type="fu" :size="30" /></div>
        </div>
      </div>

      <!-- ===== the letter ===== -->
      <Transition :name="cardTransition" mode="out-in" @after-enter="unfolding = false">
        <article v-if="phase === 'open'" ref="letterEl" :key="wish._id" class="letter" @pointerenter="onPointerEnter" @pointerleave="onPointerLeave">
          <span class="tape" aria-hidden="true" />
          <button class="close" :aria-label="t('card.close')" @click="emit('close')">✕</button>

          <!-- postage stamp (福) + postmark -->
          <div class="stamp" aria-hidden="true">
            <div class="stamp-face"><OrnamentIcon type="fu" :size="46" /></div>
            <span class="postmark"><b>{{ postmark }}</b></span>
          </div>

          <header class="letter-head">
            <p class="dear">{{ t('card.from', { name: wish.nickname }) }}</p>
            <p class="meta">
              {{ dateText }}<template v-if="wish.originalLang && wish.originalLang !== 'other'">
                · {{ t('card.origLang', { lang: t('langNames.' + wish.originalLang) }) }}</template>
            </p>
          </header>

          <blockquote class="body" :lang="cardLang === 'original' ? wish.originalLang : cardLang">
            <div
              ref="viewport"
              class="viewport ruled"
              :class="{ scrollable, 'at-top': atTop, 'at-end': atEnd }"
              :style="sheetH ? { height: sheetH + 'px' } : null"
            >
              <div ref="flow" class="flow">{{ text }}</div>
            </div>
          </blockquote>

          <div class="sign-row">
            <p class="sign">— {{ wish.nickname }}</p>
          </div>

          <footer class="letter-foot">
            <div class="langs" role="group">
              <button
                v-for="o in langOptions"
                :key="o.code"
                :class="{ active: cardLang === o.code }"
                @click="cardLang = o.code"
              >{{ o.label }}</button>
            </div>
            <nav class="letter-nav">
              <button class="ink-btn" :disabled="total < 2" :title="t('card.prev')" :aria-label="t('card.prev')" @click="emit('prev')">‹</button>
              <span class="counter">{{ index + 1 }} / {{ total }}</span>
              <button class="ink-btn" :disabled="total < 2" :title="t('card.next')" :aria-label="t('card.next')" @click="emit('next')">›</button>
            </nav>
            <p v-if="gestureActive" class="gesture-hint">⏸ {{ t('card.gestureHint') }}</p>
          </footer>
        </article>
      </Transition>
    </div>
  </Transition>
</template>

<style scoped>
.wish-modal {
  position: fixed; z-index: 45; top: 50%; right: max(5vw, 32px); transform: translateY(-50%);
  width: min(440px, calc(100vw - 24px));
  --paper: #fbf0d0;
  --paper-2: #f2deaa;
  --ink: #3a2a1e;
  --ink-dim: #8a6e55;
  --rule: rgba(176, 128, 82, .24);
  --lh: 1.62;
  --serif: 'Lora', 'Noto Serif SC', 'Noto Serif Thai', 'Songti SC', 'SimSun', Georgia, serif;
  --hand: 'Lora', 'Ma Shan Zheng', 'Charm', 'Kaiti SC', 'KaiTi', cursive;
}

/* ------------------------------------------------------------- envelope */
.env-stage { display: grid; place-items: center; height: 300px; cursor: pointer; perspective: 1200px; }
.envelope {
  position: relative; width: 300px; height: 190px;
  animation: env-drop .5s cubic-bezier(.2, 1.3, .4, 1) both;
  filter: drop-shadow(0 18px 30px rgba(0, 0, 0, .45));
}
.env-back, .env-pocket, .env-flap { position: absolute; inset: 0; border-radius: 6px; }
.env-back { background: #d9c095; }
.env-pocket {
  z-index: 3;
  background: linear-gradient(170deg, #f4e5c3, #e6d0a3);
  clip-path: polygon(0 0, 50% 52%, 100% 0, 100% 100%, 0 100%);
}
.env-pocket::after { /* accent stripe along the bottom */
  content: ''; position: absolute; left: 0; right: 0; bottom: 14px; height: 4px;
  background: repeating-linear-gradient(90deg, var(--accent) 0 14px, transparent 14px 22px); opacity: .7;
}
.env-flap {
  z-index: 4; transform-origin: top center; transform: perspective(700px) rotateX(0deg);
  background: linear-gradient(180deg, #ead7ad, #dcc292);
  clip-path: polygon(0 0, 100% 0, 50% 58%);
  transition: transform .45s cubic-bezier(.4, 0, .2, 1), z-index 0s .22s;
}
.env-seal {
  position: absolute; z-index: 5; left: 50%; top: 58%; width: 46px; height: 46px; margin: -23px 0 0 -23px;
  display: grid; place-items: center; border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--accent) 70%, #fff), var(--accent) 55%, color-mix(in srgb, var(--accent) 60%, #000));
  box-shadow: 0 2px 6px rgba(0, 0, 0, .35), inset 0 0 0 3px rgba(0, 0, 0, .12);
  transition: transform .3s ease, opacity .3s ease;
}
.env-letter {
  position: absolute; z-index: 2; left: 16px; right: 16px; top: 10px; height: 160px;
  padding: 16px 16px 0; border-radius: 4px; background: var(--paper); color: var(--ink);
  box-shadow: 0 2px 10px rgba(0, 0, 0, .15);
  transition: transform .55s cubic-bezier(.3, .9, .3, 1.1);
}
.env-letter p { margin: 0 0 10px; font-family: var(--hand); font-weight: 700; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.env-letter i { display: block; height: 7px; margin: 0 0 10px; border-radius: 4px; background: var(--rule); }
.env-letter i:nth-of-type(2) { width: 85%; }
.env-letter i:nth-of-type(3) { width: 60%; }
.envelope.s1 .env-seal, .envelope.s2 .env-seal { transform: scale(.4); opacity: 0; }
.envelope.s1 .env-flap, .envelope.s2 .env-flap { transform: perspective(700px) rotateX(180deg); z-index: 1; }
.envelope.s2 .env-letter { transform: translateY(-112px); }
.envelope.s2 { animation: env-sink .6s .1s ease-in forwards; }
@keyframes env-drop { from { transform: translateY(-90px) rotate(-8deg) scale(.7); opacity: 0; } }
@keyframes env-sink { to { transform: translateY(40px); } }

/* ------------------------------------------------------------- the letter (whole card is paper) */
.letter {
  position: relative; padding: 22px 22px 12px; border-radius: 4px;
  color: var(--ink); font-family: var(--serif);
  background:
    radial-gradient(ellipse at 20% 0%, rgba(255, 255, 255, .7), transparent 55%),
    radial-gradient(ellipse at 100% 100%, rgba(214, 170, 110, .22), transparent 60%),
    linear-gradient(175deg, var(--paper), var(--paper-2));
  box-shadow: 0 1px 1px rgba(0, 0, 0, .08), 0 14px 40px rgba(0, 0, 0, .5), 0 0 50px color-mix(in srgb, var(--accent) 22%, transparent),
    inset 0 0 60px rgba(180, 130, 70, .18);
}
.letter::after { /* faint paper grain */
  content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit; opacity: .5;
  background: repeating-radial-gradient(circle at 30% 40%, rgba(120, 80, 40, .025) 0 1px, transparent 1px 3px);
}
/* washi tape holding the letter, in the ornament's colour */
.tape {
  position: absolute; z-index: 2; top: -11px; left: 50%; width: 96px; height: 24px; transform: translateX(-50%) rotate(-3deg);
  background: color-mix(in srgb, var(--accent) 55%, rgba(255, 255, 255, .35));
  opacity: .85; box-shadow: 0 1px 3px rgba(0, 0, 0, .15);
  clip-path: polygon(3% 0, 97% 4%, 100% 50%, 96% 100%, 2% 96%, 0 50%);
}

.close {
  position: absolute; z-index: 3; top: -10px; right: -10px; width: 28px; height: 28px; border-radius: 50%;
  border: 0; background: var(--ink); color: var(--paper); font-size: 12px; font-weight: 700;
  box-shadow: 0 3px 10px rgba(0, 0, 0, .35); transition: transform .2s;
}
.close:hover { transform: rotate(90deg) scale(1.05); }

/* postage stamp */
.stamp { position: absolute; top: 14px; right: 16px; transform: rotate(4deg) scale(.78); transform-origin: top right; }
.stamp-face {
  width: 62px; height: 72px; display: grid; place-items: center;
  background: color-mix(in srgb, var(--accent) 22%, #fffaf0);
  border: 2px solid color-mix(in srgb, var(--accent) 60%, #fff);
  outline: 4px dotted var(--paper); outline-offset: -1px; /* perforated edge */
  box-shadow: 0 0 0 4px #fffaf0, 0 2px 6px rgba(0, 0, 0, .25);
}
.postmark {
  position: absolute; left: -26px; bottom: -14px; width: 54px; height: 54px; border-radius: 50%;
  display: grid; place-items: center; transform: rotate(-16deg);
  border: 2px solid rgba(120, 30, 25, .55); color: rgba(120, 30, 25, .7);
  font: 700 10px/1 var(--serif); letter-spacing: .5px; text-align: center;
}
.postmark::before { content: ''; position: absolute; inset: 4px; border-radius: 50%; border: 1px solid rgba(120, 30, 25, .4); }

.letter-head { padding-right: 64px; margin-bottom: 8px; min-height: 50px; }
.dear { margin: 0; font-family: var(--hand); font-weight: 700; font-size: 22px; line-height: 1.2; color: color-mix(in srgb, var(--accent) 45%, var(--ink)); }
.meta { margin: 4px 0 0; font-size: 11.5px; font-style: italic; color: var(--ink-dim); }

/* writing area */
.body { position: relative; margin: 0; padding: 2px 0 2px 16px; font-size: 15.5px; line-height: var(--lh); }
.body::before { /* red margin line */
  content: ''; position: absolute; left: 4px; top: 0; bottom: 0; width: 2px; border-radius: 2px;
  background: color-mix(in srgb, #d9534f 65%, transparent);
}
.ruled {
  background-image: repeating-linear-gradient(to bottom, transparent 0, transparent calc(var(--lh) * 1em - 1px),
    var(--rule) calc(var(--lh) * 1em - 1px), var(--rule) calc(var(--lh) * 1em));
}
.viewport { overflow: hidden; min-height: calc(var(--lh) * 2em); background-attachment: local; }
/* long letters scroll (by themselves, or by hand); the edges fade where there is more text */
.viewport.scrollable { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(138, 110, 85, .45) transparent;
  --fade-top: 18px; --fade-end: 26px;
  mask-image: linear-gradient(to bottom, transparent 0, #000 var(--fade-top), #000 calc(100% - var(--fade-end)), transparent 100%); }
.viewport.scrollable.at-top { --fade-top: 0px; }
.viewport.scrollable.at-end { --fade-end: 0px; }
.viewport::-webkit-scrollbar { width: 4px; }
.viewport::-webkit-scrollbar-thumb { background: rgba(138, 110, 85, .45); border-radius: 4px; }
.flow { white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
.sign-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 4px; min-height: 26px; }
.sign { margin: 0 0 0 auto; font-family: var(--hand); font-weight: 700; font-size: 18px; color: color-mix(in srgb, var(--accent) 40%, var(--ink)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 60%; }

.letter-foot { flex-wrap: wrap; display: flex; align-items: center; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed rgba(138, 110, 85, .45); }
.langs { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 2px; font-family: var(--font); }
.langs button {
  border: 0; background: transparent; padding: 3px 7px; border-radius: 999px; font-size: 11.5px; color: var(--ink-dim); transition: .2s;
}
.langs button:hover { color: var(--ink); background: rgba(138, 110, 85, .12); }
.langs button.active { color: var(--ink); font-weight: 700; background: color-mix(in srgb, var(--accent) 30%, transparent); box-shadow: inset 0 -2px 0 var(--accent); }
.letter-nav { flex: none; display: flex; align-items: center; gap: 6px; }
.ink-btn {
  width: 24px; height: 24px; padding: 0; border-radius: 50%; border: 1.5px solid var(--ink); background: transparent;
  color: var(--ink); font: 600 14px/1 var(--font); transition: .2s;
}
.ink-btn:not(:disabled):hover { background: var(--ink); color: var(--paper); }
.ink-btn:disabled { opacity: .35; cursor: default; }
.counter { font-size: 11.5px; font-style: italic; color: var(--ink-dim); font-variant-numeric: tabular-nums; }
.gesture-hint { flex-basis: 100%; margin: 4px 0 0; text-align: center; font-size: 11px; color: var(--ink-dim); }

/* ------------------------------------------------------------- transitions */
.modal-enter-active, .modal-leave-active { transition: opacity .3s ease, transform .35s cubic-bezier(.2, .9, .3, 1.2); }
.modal-enter-from, .modal-leave-to { opacity: 0; transform: translateY(-46%) scale(.94); }

.unfold-enter-active { animation: unfold .55s cubic-bezier(.25, .9, .3, 1.05) both; transform-origin: 50% 0; }
.unfold-leave-active { transition: opacity .15s; }
.unfold-leave-to { opacity: 0; }
@keyframes unfold {
  0% { opacity: 0; transform: perspective(1200px) translateY(30px) rotateX(-75deg) scale(.75); }
  60% { opacity: 1; }
  100% { transform: none; }
}

.slide-next-enter-active, .slide-next-leave-active, .slide-prev-enter-active, .slide-prev-leave-active { transition: opacity .22s ease, transform .22s ease; }
.slide-next-enter-from { opacity: 0; transform: translateX(60px) rotate(2deg); }
.slide-next-leave-to { opacity: 0; transform: translateX(-60px) rotate(-2deg); }
.slide-prev-enter-from { opacity: 0; transform: translateX(-60px) rotate(-2deg); }
.slide-prev-leave-to { opacity: 0; transform: translateX(60px) rotate(2deg); }

@media (max-aspect-ratio: 9/10), (max-width: 720px) {
  .wish-modal { top: auto; right: 50%; bottom: 12px; transform: translateX(50%); }
  .modal-enter-from, .modal-leave-to { transform: translate(50%, 30px); }
  .letter { padding: 18px 16px 10px; }
  .body { font-size: 15px; }
  .dear { font-size: 19px; }
  .letter-head { min-height: 44px; padding-right: 56px; margin-bottom: 6px; }
  .stamp { top: 12px; right: 12px; transform: rotate(4deg) scale(.66); transform-origin: top right; }
  .close { top: -10px; right: -6px; }
  .env-stage { height: 260px; }
}
</style>
