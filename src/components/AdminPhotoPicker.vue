<script setup>
/**
 * Polaroid photo + frame picker for the admin dialogs (add a polaroid / edit a wish).
 *   kind: 'current' (keep the wish's photo, only when `current` is given) | 'preset' | 'photo' (own upload)
 * The chosen file is compressed here; the parent uploads `blob` when it saves.
 */
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { useI18n } from '../i18n/index.js';
import { PRESETS } from '../constants.js';
import { FRAMES, frameStyle } from '../frames.js';
import { compressPhoto } from '../photo/compress.js';

const props = defineProps({
  current: { type: String, default: '' }, // src of the wish's photo now (edit only)
  disabled: { type: Boolean, default: false },
});
const kind = defineModel('kind', { type: String, default: 'preset' });
const preset = defineModel('preset', { type: String, default: PRESETS[0].id });
const frame = defineModel('frame', { type: String, default: 'gold' });
const blob = defineModel('blob', { default: null });
const emit = defineEmits(['error']);
const { t } = useI18n();

const reading = ref(false);
const blobUrl = ref('');
watch(blob, (b) => {
  if (blobUrl.value) URL.revokeObjectURL(blobUrl.value);
  blobUrl.value = b ? URL.createObjectURL(b) : '';
}, { immediate: true });
onBeforeUnmount(() => blobUrl.value && URL.revokeObjectURL(blobUrl.value));

const preview = computed(() =>
  kind.value === 'current' ? props.current : kind.value === 'photo' ? blobUrl.value : PRESETS.find((p) => p.id === preset.value)?.src || ''
);
const kinds = computed(() => [...(props.current ? ['current'] : []), 'preset', 'photo']);
const kindLabel = (k) => (k === 'current' ? t('admin.photoKeep') : k === 'preset' ? t('submit.kindPreset') : t('submit.kindPhoto'));

async function onPick(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  reading.value = true;
  emit('error', '');
  try {
    blob.value = (await compressPhoto(file)).blob;
  } catch {
    emit('error', 'invalid');
  } finally {
    reading.value = false;
  }
}
</script>

<template>
  <div class="app-picker">
    <span class="note-card" :style="frameStyle(frame)"><img v-if="preview" :src="preview" alt="" /></span>
    <div class="side">
      <span class="pills" role="radiogroup" :aria-label="t('submit.kind')">
        <label v-for="k in kinds" :key="k" :class="{ on: kind === k }">
          <input v-model="kind" type="radio" :value="k" class="sr-only" :disabled="disabled" />{{ kindLabel(k) }}
        </label>
      </span>
      <div v-if="kind === 'preset'" class="presets" role="radiogroup" :aria-label="t('submit.presetPick')">
        <label v-for="(p, i) in PRESETS" :key="p.id" :class="{ on: preset === p.id }">
          <input v-model="preset" type="radio" :value="p.id" class="sr-only" :disabled="disabled" />
          <img :src="p.src" :alt="t('submit.presetAlt', { n: i + 1 })" loading="lazy" decoding="async" />
        </label>
      </div>
      <label v-else-if="kind === 'photo'" class="btn sm file">
        <input type="file" accept="image/*" class="sr-only" :disabled="reading || disabled" @change="onPick" />
        {{ reading ? t('submit.photoReading') : blob ? t('submit.photoChange') : '＋ ' + t('submit.photoPick') }}
      </label>
      <span class="pills" role="radiogroup" :aria-label="t('frames.admin')">
        <label v-for="f in FRAMES" :key="f.id" :class="{ on: frame === f.id }">
          <input v-model="frame" type="radio" :value="f.id" class="sr-only" :disabled="disabled" />
          <i :style="frameStyle(f.id)" />{{ t('frames.' + f.id) }}
        </label>
      </span>
    </div>
  </div>
</template>

<style scoped>
.app-picker { display: flex; gap: 16px; align-items: flex-start; margin-top: 4px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.note-card { flex: 0 0 auto; display: block; width: 110px; padding: 5px 5px 16px; border-radius: 2px; background: var(--frame-bg); box-shadow: 0 4px 12px rgba(0, 0, 0, .35); }
.note-card img { display: block; width: 100%; height: 120px; object-fit: cover; }
.side { flex: 1; min-width: 0; display: grid; gap: 10px; }
.pills { display: flex; flex-wrap: wrap; gap: 6px; }
.pills label { display: flex; align-items: center; gap: 8px; padding: 5px 12px; border-radius: 999px; cursor: pointer; font-size: 13px;
  border: 1px solid var(--glass-border); color: var(--text-dim); }
.pills label.on { color: var(--text); border-color: var(--brand); background: rgba(190, 40, 30, .12); }
.pills i { width: 16px; height: 20px; margin-left: -6px; border-radius: 2px; background: var(--frame-bg); }
.presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); grid-auto-rows: 58px; gap: 6px; max-height: 132px; overflow-y: auto; padding: 2px; }
.presets label { display: block; border-radius: 6px; overflow: hidden; cursor: pointer; border: 2px solid transparent; opacity: .7; transition: .15s; }
.presets label.on { border-color: var(--brand); opacity: 1; }
.presets img { display: block; width: 100%; height: 100%; object-fit: cover; }
.file { justify-self: start; cursor: pointer; }
@media (max-width: 520px) { .app-picker { flex-direction: column; } }
</style>
