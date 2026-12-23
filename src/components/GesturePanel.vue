<script setup>
/**
 * Collapsible camera window + hand-skeleton overlay + gesture legend.
 * Owns the GestureController; re-emits semantic events to the parent.
 */
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { useI18n } from '../i18n/index.js';
import { GestureController } from '../gestures/GestureController.js';
import { isLowSpec } from '../perf.js';

const props = defineProps({
  mode: { type: String, default: 'browse' }, // 'browse' | 'modal'
  autoCollapse: { type: Boolean, default: false }, // e.g. small screens while a card is open
});
const emit = defineEmits(['aim', 'spin', 'pinch', 'fist', 'scatter', 'gather', 'active-change']);
const { t } = useI18n();

const videoEl = ref(null);
const canvasEl = ref(null);
const expanded = ref(false); // a small pill until opened: keeps the scene clean
const state = ref('off'); // off | loading | on | error
const errorKey = ref('');
const status = ref({ hands: 0, gesture: 'idle', fps: 0, cooldown: 0 });
let controller = null;

const legend = computed(() => [
  { key: 'aim', icon: '☝️', active: true },
  { key: 'pinch', icon: '👌', active: true },
  { key: 'swipe', icon: '🖐️', active: props.mode === 'browse' },
  { key: 'scatter', icon: '👐', active: props.mode === 'browse' },
  { key: 'gather', icon: '✊✊', active: props.mode === 'browse' },
  { key: 'fist', icon: '✊', active: true },
]);

const statusText = computed(() => t('gesture.state.' + status.value.gesture));
const HIGHLIGHT = { point: 'aim', cursor: 'aim', pinch: 'pinch', click: 'pinch', swipe: 'swipe', open: 'swipe', both_open: 'scatter', both_fist: 'gather', fist: 'fist' };
const highlightKey = computed(() => HIGHLIGHT[status.value.gesture] || '');

async function toggleCamera() {
  if (state.value === 'on' || state.value === 'loading') return stopCamera();
  state.value = 'loading';
  errorKey.value = '';
  expanded.value = true;
  try {
    if (!controller) {
      controller = new GestureController({ video: videoEl.value, canvas: canvasEl.value, lowSpec: isLowSpec.value });
      controller.on('aim', (p) => emit('aim', p));
      controller.on('spin', (p) => emit('spin', p.impulse));
      controller.on('pinch', () => emit('pinch'));
      controller.on('fist', () => emit('fist'));
      controller.on('scatter', () => emit('scatter'));
      controller.on('gather', () => emit('gather'));
      controller.on('status', (s) => (status.value = s));
    }
    controller.setMode(props.mode);
    await controller.start();
    state.value = 'on';
    emit('active-change', true);
  } catch (e) {
    console.error('[GesturePanel]', e);
    controller?.stop();
    state.value = 'error';
    errorKey.value =
      { denied: 'gesture.denied', unsupported: 'gesture.unsupported', model: 'gesture.modelError' }[e.code] || 'gesture.cameraError';
    emit('active-change', false);
  }
}

function stopCamera() {
  controller?.stop();
  state.value = 'off';
  emit('active-change', false);
}

watch(() => props.mode, (m) => controller?.setMode(m));
watch(isLowSpec, (low) => controller?.setLowSpec(low));
watch(() => props.autoCollapse, (c) => { if (c) expanded.value = false; });
onBeforeUnmount(() => {
  controller?.destroy();
  controller = null;
});
</script>

<template>
  <aside class="gesture-panel glass" :class="{ collapsed: !expanded, raised: autoCollapse && !expanded }">
    <header class="gp-head">
      <span class="dot" :class="state" />
      <strong>{{ t('gesture.title') }}</strong>
      <button class="btn btn-icon gp-toggle" :aria-expanded="expanded" :title="expanded ? '−' : '+'" @click="expanded = !expanded">
        {{ expanded ? '–' : '📷' }}
      </button>
    </header>

    <div v-show="expanded" class="gp-body">
      <div class="cam" :class="{ live: state === 'on' }">
        <video ref="videoEl" playsinline muted />
        <canvas ref="canvasEl" />
        <div v-if="state !== 'on'" class="cam-placeholder">
          <div v-if="state === 'loading'" class="spinner" />
          <p v-if="state === 'loading'">{{ t('gesture.loading') }}</p>
          <p v-else-if="state === 'error'" class="err">{{ t(errorKey) }}</p>
          <p v-else>{{ t('gesture.off') }}</p>
        </div>
        <div v-if="state === 'on'" class="cam-status">
          <span>{{ statusText }}</span>
          <span class="fps">{{ status.fps }} fps</span>
          <i class="cooldown" :style="{ transform: `scaleX(${status.cooldown})` }" />
        </div>
      </div>

      <button class="btn cam-btn" :class="state === 'on' ? '' : 'btn-gold'" :disabled="state === 'loading'" @click="toggleCamera">
        {{ state === 'on' ? '⏹ ' + t('gesture.disable') : '📷 ' + t('gesture.enable') }}
      </button>
      <p class="privacy">🔒 {{ t('gesture.privacy') }}</p>

      <h4>{{ t('gesture.legendTitle') }}</h4>
      <ul class="legend">
        <li v-for="g in legend" :key="g.key" :class="{ dim: !g.active, hit: highlightKey === g.key }">
          <span class="ico">{{ g.icon }}</span>
          <span class="txt">
            <b>{{ t(`gesture.legend.${g.key}.name`) }}</b>
            <small>{{ t(`gesture.legend.${g.key}.${mode === 'modal' && (g.key === 'aim' || g.key === 'pinch') ? 'descLetter' : 'desc'}`) }}</small>
          </span>
        </li>
      </ul>
    </div>
  </aside>
</template>

<style scoped>
.gesture-panel {
  position: fixed; right: 16px; bottom: 16px; z-index: 40;
  width: 300px; padding: 12px; max-height: calc(100vh - 96px); overflow-y: auto;
  transition: width .25s ease;
}
.gesture-panel.collapsed { width: auto; }
.gp-head { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.gp-head strong { margin-right: auto; }
.gp-toggle { width: 30px; height: 30px; font-size: 15px; }
.dot { width: 9px; height: 9px; border-radius: 50%; background: #777; }
.dot.on { background: var(--brand); box-shadow: 0 0 10px var(--brand); animation: blink 1.6s ease-in-out infinite; }
.dot.loading { background: var(--brand); animation: blink 1s infinite; }
.dot.error { background: #ff5a5a; }
.gp-body { margin-top: 10px; }
.cam { position: relative; aspect-ratio: 4 / 3; border-radius: 12px; overflow: hidden; background: #2a0a0c; border: 1px solid var(--glass-border); }
.cam video, .cam canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
.cam video { opacity: 0; } /* the camera image is never shown: only the hand skeleton is drawn */
.cam.live { background: radial-gradient(ellipse at 50% 45%, rgba(245, 190, 120, .12), transparent 70%), #2a0a0c; }
.cam.live::before { /* faint dot grid so the hand has a sense of space */
  content: ''; position: absolute; inset: 0; pointer-events: none; opacity: .5;
  background: radial-gradient(circle, rgba(245, 190, 120, .25) 1px, transparent 1.5px) 0 0 / 18px 18px;
}
.cam-placeholder { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; padding: 14px; font-size: 13px; color: #f6dcc9; }
.cam-placeholder .err { color: #ffb3a6; }
.cam-status { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; padding: 6px 10px; font-size: 12px; color: #fff1e2; background: linear-gradient(transparent, rgba(0, 0, 0, .7)); }
.cam-status .fps { opacity: .7; }
.cooldown { position: absolute; left: 0; bottom: 0; height: 3px; width: 100%; background: var(--brand); transform-origin: left; transition: transform .1s linear; }
.cam-btn { width: 100%; margin-top: 10px; }
.privacy { font-size: 11px; color: var(--text-dim); margin: 8px 2px 4px; }
h4 { margin: 12px 0 6px; font-size: 13px; color: var(--brand); }
.legend { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.legend li { display: flex; gap: 10px; align-items: center; padding: 6px 8px; border-radius: 10px; background: rgba(190, 40, 30, .05); transition: .2s; }
.legend li.dim { opacity: .45; }
.legend li.hit { background: rgba(190, 40, 30, .22); box-shadow: inset 0 0 0 1px rgba(190, 40, 30, .6); opacity: 1; }
.legend .ico { font-size: 20px; width: 40px; text-align: center; flex-shrink: 0; }
.legend .txt { display: flex; flex-direction: column; font-size: 12.5px; line-height: 1.35; }
.legend small { color: var(--text-dim); font-size: 11.5px; }
.spinner { width: 28px; height: 28px; margin: 0 auto 8px; border: 3px solid rgba(255, 255, 255, .2); border-top-color: var(--brand); border-radius: 50%; animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes blink { 50% { opacity: .3; } }
@media (max-width: 640px) {
  .gesture-panel { right: 10px; bottom: 10px; width: min(280px, calc(100vw - 20px)); max-height: 60vh; }
}
/* while a bottom-sheet wish card is open, move the collapsed pill out of its way */
.gesture-panel.raised { bottom: auto; top: 64px; }
</style>
