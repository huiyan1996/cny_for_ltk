<script setup>
import { ref, reactive, computed, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from '../i18n/index.js';
import { createWish, uploadPhoto, ApiError } from '../api/wishes.js';
import { FRAMES, DEFAULT_FRAME, frameStyle } from '../frames.js';
import { compressPhoto } from '../photo/compress.js';
import FestiveBackground from '../components/FestiveBackground.vue';
import { LIMITS, PRESETS } from '../constants.js';
import { submitOpen } from '../deadline.js';

const { t } = useI18n();
const router = useRouter();

const form = reactive({ nickname: '', message: '', preset: PRESETS[0].id, frame: DEFAULT_FRAME, website: '' });
const frameVars = computed(() => frameStyle(form.frame));

/** Rough width of a caption in "em", so the polaroid caption can shrink to fit on one line. */
function captionEm(text) {
  let w = 0;
  for (const ch of Array.from(text || '')) {
    if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) w += 1;      // CJK / full-width
    else if (/[A-Z0-9@#%&MW]/.test(ch)) w += 0.7;
    else if (ch === ' ') w += 0.28;
    else w += 0.55;                                                       // lower case, Thai, other
  }
  return Math.max(w * 1.08, 1);
}
const capStyle = (text) => ({ '--cap': captionEm(text) });
const captionText = computed(() => form.nickname.trim() || t('submit.nicknamePh'));
const errors = reactive({ nickname: '', message: '', photo: '', general: '' });
const submitting = ref(false);
const phase = ref(''); // '' | 'uploading' | 'submitting'

/* ---------- polaroid photo: compressed in the browser, uploaded on submit */
const kind = ref('preset'); // 'preset' (built-in picture) | 'photo' (own upload)
const presetSrc = computed(() => PRESETS.find((p) => p.id === form.preset)?.src || '');
/** what the polaroid preview shows right now */
const previewSrc = computed(() => (kind.value === 'photo' ? photo.preview : presetSrc.value));
const photo = reactive({ blob: null, preview: '', reading: false });
let uploaded = null; // { blob, result } — so a failed submit doesn't upload the same photo twice

async function onPickPhoto(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  photo.reading = true;
  errors.photo = '';
  try {
    const { blob } = await compressPhoto(file);
    if (photo.preview) URL.revokeObjectURL(photo.preview);
    photo.blob = blob;
    photo.preview = URL.createObjectURL(blob);
  } catch {
    errors.photo = 'photo_invalid';
  } finally {
    photo.reading = false;
  }
}
function clearPhoto() {
  if (photo.preview) URL.revokeObjectURL(photo.preview);
  photo.blob = null;
  photo.preview = '';
  uploaded = null;
}
onBeforeUnmount(clearPhoto);
const result = ref(null); // { wish, demo }

const len = (s) => Array.from(s).length;
const nickLen = computed(() => len(form.nickname));
const msgLen = computed(() => len(form.message));
const msgTrimLen = computed(() => len(form.message.trim()));

function validate() {
  errors.nickname = !form.nickname.trim() ? 'required' : nickLen.value > LIMITS.nickname ? 'too_long' : '';
  const m = len(form.message.trim());
  errors.message = !m ? 'required' : m < LIMITS.messageMin ? 'too_short' : msgLen.value > LIMITS.message ? 'too_long' : '';
  errors.photo = kind.value === 'photo' ? (!photo.blob ? 'photo_required' : '') : !presetSrc.value ? 'photo_required' : '';
  return !errors.nickname && !errors.message && !errors.photo;
}

async function submit() {
  errors.general = '';
  if (!validate() || submitting.value) return;
  submitting.value = true;
  try {
    let uploadedPhoto = { preset: form.preset, src: presetSrc.value };
    if (kind.value === 'photo') {
      if (uploaded?.blob !== photo.blob) {
        phase.value = 'uploading';
        uploaded = { blob: photo.blob, result: await uploadPhoto(photo.blob) };
      }
      uploadedPhoto = uploaded.result;
    }
    phase.value = 'submitting';
    result.value = await createWish({
      nickname: form.nickname.trim(),
      message: form.message.trim(),
      photo: uploadedPhoto,
      frame: form.frame,
      website: form.website,
    });
    result.value.preview = previewSrc.value;
  } catch (e) {
    if (e instanceof ApiError && e.code === 'validation') {
      Object.assign(errors, { nickname: e.fields.nickname || '', message: e.fields.message || '' });
      if (e.fields.photo === 'required') errors.photo = 'photo_required';
      else if (e.fields.photo) {
        errors.photo = kind.value === 'photo' ? 'upload_failed' : 'photo_required';
        uploaded = null; // signature rejected: upload again next time
      }
      if (e.fields.body) errors.general = e.fields.body;
    } else if (e instanceof ApiError && e.code === 'photo_invalid') {
      errors.photo = 'photo_invalid';
    } else {
      errors.general = e instanceof ApiError ? e.code : 'network';
    }
  } finally {
    submitting.value = false;
    phase.value = '';
  }
}

function viewMine() {
  // a wish waiting for review is not in the firework yet: just go back to it
  if (result.value.pending) router.push('/');
  else router.push({ path: '/', query: { wish: result.value.wish._id } });
}
function another() {
  result.value = null;
  form.message = '';
  clearPhoto();
}
</script>

<template>
  <main class="submit-view">
    <FestiveBackground />

    <div class="wrap">
      <Transition name="flip" mode="out-in">
        <!-- ===== closed: letters ended 2027-02-05 12:00 GMT+8 (New Year's Eve) ===== -->
        <section v-if="!result && !submitOpen" key="closed" class="card glass closed">
          <div class="closed-mark" aria-hidden="true">✉</div>
          <h1>{{ t('submit.closedTitle') }}</h1>
          <p class="sub">{{ t('submit.closedDesc') }}</p>
          <div class="actions">
            <button class="btn btn-gold" @click="router.push('/')">{{ t('submit.backHome') }}</button>
          </div>
        </section>

        <!-- ===== form ===== -->
        <form v-else-if="!result" key="form" class="card glass" novalidate @submit.prevent="submit">
          <h1>{{ t('submit.title') }}</h1>
          <p class="sub">{{ t('submit.subtitle') }}</p>

          <label class="field">
            <span class="label">{{ t('submit.nickname') }} <em>{{ nickLen }}/{{ LIMITS.nickname }}</em></span>
            <input v-model="form.nickname" :maxlength="LIMITS.nickname" :placeholder="t('submit.nicknamePh')" autocomplete="nickname" :class="{ invalid: errors.nickname }" @input="errors.nickname = ''" />
            <small v-if="errors.nickname" class="err">{{ t('submit.err.' + errors.nickname) }}</small>
          </label>

          <label class="field">
            <span class="label">{{ t('submit.message') }} <em :class="{ short: msgTrimLen < LIMITS.messageMin }">{{ msgTrimLen }}/{{ LIMITS.messageMin }}+</em></span>
            <textarea v-model="form.message" rows="5" :placeholder="t('submit.messagePh')" :class="{ invalid: errors.message }" @input="errors.message = ''" />
            <small v-if="errors.message" class="err">{{ t('submit.err.' + errors.message, { n: LIMITS.messageMin }) }}</small>
          </label>

          <!-- honeypot (hidden from humans) -->
          <input v-model="form.website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true" name="website" />

          <fieldset class="field">
            <legend class="label">{{ t('submit.kind') }}</legend>
            <div class="kinds">
              <label class="kind" :class="{ selected: kind === 'preset' }">
                <input v-model="kind" type="radio" name="kind" value="preset" class="sr-only" @change="errors.photo = ''" />
                <span class="kind-thumb" :style="frameVars"><img :src="presetSrc" alt="" /></span>
                <span><b>{{ t('submit.kindPreset') }}</b><small>{{ t('submit.kindPresetDesc') }}</small></span>
              </label>
              <label class="kind" :class="{ selected: kind === 'photo' }">
                <input v-model="kind" type="radio" name="kind" value="photo" class="sr-only" @change="errors.photo = ''" />
                <span class="kind-thumb up" :style="frameVars">＋</span>
                <span><b>{{ t('submit.kindPhoto') }}</b><small>{{ t('submit.kindPhotoDesc') }}</small></span>
              </label>
            </div>
          </fieldset>

          <div v-if="kind === 'preset'" class="field">
            <div class="label">{{ t('submit.presetPick') }}</div>
            <div class="preset-row">
              <span class="polaroid preview-card" :style="frameVars" aria-hidden="true">
                <span class="window"><img :src="presetSrc" alt="" /></span>
                <span class="caption" :style="capStyle(captionText)">{{ captionText }}</span>
              </span>
              <div class="presets" role="radiogroup" :aria-label="t('submit.presetPick')">
                <label v-for="(p, i) in PRESETS" :key="p.id" class="preset" :class="{ selected: form.preset === p.id }">
                  <input v-model="form.preset" type="radio" name="preset" :value="p.id" class="sr-only" @change="errors.photo = ''" />
                  <img :src="p.src" :alt="t('submit.presetAlt', { n: i + 1 })" loading="lazy" decoding="async" />
                </label>
              </div>
            </div>
            <small v-if="errors.photo" class="err">{{ t('submit.err.' + errors.photo) }}</small>
          </div>

          <div v-else class="field photo-field">
            <span class="label">{{ t('submit.photo') }}</span>
            <div class="polaroid-row">
              <label class="polaroid" :style="frameVars" :class="{ empty: !photo.preview, invalid: errors.photo }">
                <input type="file" accept="image/*" class="sr-only" :disabled="photo.reading || submitting" @change="onPickPhoto" />
                <span class="window">
                  <img v-if="photo.preview" :src="photo.preview" alt="" />
                  <span v-else class="pick">{{ photo.reading ? t('submit.photoReading') : '＋ ' + t('submit.photoPick') }}</span>
                </span>
                <span class="caption" :style="capStyle(captionText)">{{ captionText }}</span>
              </label>
              <div class="photo-side">
                <label v-if="photo.preview" class="btn change">
                  <input type="file" accept="image/*" class="sr-only" :disabled="photo.reading || submitting" @change="onPickPhoto" />
                  {{ t('submit.photoChange') }}
                </label>
                <small class="dim">{{ t('submit.photoHint') }}</small>
              </div>
            </div>
            <small v-if="errors.photo" class="err">{{ t('submit.err.' + errors.photo) }}</small>
          </div>

          <fieldset class="field">
            <legend class="label">{{ t('frames.label') }}</legend>
            <div class="frames" role="radiogroup">
              <label v-for="f in FRAMES" :key="f.id" class="frame-opt" :class="{ selected: form.frame === f.id }">
                <input v-model="form.frame" type="radio" name="frame" :value="f.id" class="sr-only" />
                <span class="frame-swatch" :style="frameStyle(f.id)"><i /></span>
                <span>{{ t('frames.' + f.id) }}</span>
              </label>
            </div>
          </fieldset>

          <p v-if="errors.general" class="err general">{{ t('submit.err.' + errors.general) }}</p>

          <button class="btn btn-primary submit" type="submit" :disabled="submitting">
            <span v-if="submitting" class="spinner" />
            {{ phase === 'uploading' ? t('submit.uploading') : submitting ? t('submit.submitting') : t('submit.submit') }}
          </button>
        </form>

        <!-- ===== success ===== -->
        <section v-else key="ok" class="card glass success">
          <div class="burst" aria-hidden="true">
            <i v-for="n in 14" :key="n" :style="{ '--i': n }" />
          </div>
          <div class="hanging">
            <span class="polaroid mini" :style="frameStyle(result.wish.frame || form.frame)">
              <span class="window"><img :src="result.preview || result.wish.photo?.src" alt="" /></span>
              <span class="caption" :style="capStyle(result.wish.nickname)">{{ result.wish.nickname }}</span>
            </span>
          </div>
          <div class="check">✓</div>
          <h1>{{ result.pending ? t('submit.pendingTitle') : t('submit.successTitle') }}</h1>
          <p class="sub">{{ result.pending ? t('submit.pendingDesc') : t('submit.successDesc') }}</p>
          <p v-if="result.demo" class="demo">{{ t('submit.demoSaved') }}</p>

          <div class="preview">
            <p><b>中文</b>{{ result.wish.content.zh }}</p>
            <p><b>EN</b>{{ result.wish.content.en }}</p>
            <p><b>ไทย</b>{{ result.wish.content.th }}</p>
          </div>

          <div class="actions">
            <button class="btn btn-gold" @click="viewMine">{{ result.pending ? t('submit.backHome') : t('submit.viewMine') }}</button>
            <button class="btn" @click="another">{{ t('submit.another') }}</button>
          </div>
        </section>
      </Transition>
    </div>
  </main>
</template>

<style scoped>
.submit-view { position: fixed; inset: 0; overflow-y: auto; }
.wrap { position: relative; z-index: 1; min-height: 100%; display: grid; place-items: center; padding: 84px 16px 32px; }
.card { width: min(560px, 100%); padding: 30px 28px; position: relative; overflow: hidden; }
.card::before { content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
  background: radial-gradient(circle at 0 0, rgba(190, 40, 30, .12), transparent 45%), radial-gradient(circle at 100% 100%, rgba(60, 150, 95, .08), transparent 45%); }
.card > * { position: relative; }
h1 { margin: 0 0 6px; font: 400 29px/1.3 var(--serif); color: #a81d18; text-align: center; letter-spacing: .02em; }
.sub { margin: 0 0 22px; text-align: center; color: var(--text-dim); font-size: 14px; }

.field { display: block; margin: 0 0 16px; border: 0; padding: 0; }
.label { display: flex; justify-content: space-between; font-size: 14px; font-weight: 600; margin-bottom: 7px; padding: 0; }
.label em { font-style: normal; font-weight: 400; font-size: 12px; color: var(--text-dim); }
.label em.short { color: #b05a10; }
input:not(.sr-only):not(.hp), textarea {
  width: 100%; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, .6); outline: none; transition: border-color .2s, box-shadow .2s; resize: vertical;
}
input:focus, textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px rgba(190, 40, 30, .2); }
.invalid { border-color: #d42a22 !important; }
.err { color: #b3120c; font-size: 12.5px; display: block; margin-top: 5px; }
.err.general { text-align: center; }
.hp { position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0; }

.kinds { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.kind {
  display: flex; gap: 10px; align-items: center; padding: 12px; border-radius: 14px; cursor: pointer;
  background: rgba(255, 255, 255, .45); border: 1px solid var(--glass-border); transition: .2s;
}
.kind span { display: flex; flex-direction: column; gap: 2px; }
.kind b { font-size: 14px; font-weight: 600; }
.kind small { font-size: 11.5px; color: var(--text-dim); line-height: 1.35; }
.kind:hover { background: rgba(190, 40, 30, .08); }
.kind.selected { border-color: var(--brand); background: rgba(190, 40, 30, .14); box-shadow: 0 0 22px rgba(190, 40, 30, .18); }
.kind:focus-within { outline: 2px solid var(--brand); outline-offset: 2px; }

.polaroid-row { display: flex; gap: 16px; align-items: flex-start; }
.polaroid {
  flex: 0 0 auto; display: flex; flex-direction: column; width: 150px; padding: 10px 10px 0; cursor: pointer;
  background: var(--frame-bg, linear-gradient(142deg, #a8792a 0%, #e9c878 18%, #f6e2a6 32%, #c89a45 48%, #ecd08a 66%, #b88a36 82%, #d9b462 100%)); border-radius: 3px; box-shadow: 0 8px 22px rgba(90, 20, 10, .35), inset 0 0 0 1px rgba(255, 244, 205, .3); transform: rotate(-2deg); transition: transform .3s var(--ease);
}
.polaroid:hover { transform: rotate(0deg) translateY(-2px); }
.polaroid.invalid { outline: 2px solid #b3120c; outline-offset: 3px; }
.polaroid:focus-within { outline: 2px solid var(--brand); outline-offset: 3px; }
.polaroid .window { display: grid; place-items: center; aspect-ratio: 440 / 412; background: #4a1512; overflow: hidden; }
.polaroid .window img { width: 100%; height: 100%; object-fit: cover; display: block; }
.polaroid .pick { font-size: 12px; color: #fdeee0; text-align: center; padding: 8px; }
.polaroid { container-type: inline-size; }
/* shrinks to fit the name on one line (17px … 10px; past that, very long names end in …) */
.polaroid .caption { font: clamp(10px, calc(100cqw / var(--cap, 6)), 17px) / 40px var(--serif); color: var(--frame-ink, #3a2810); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.polaroid.empty .caption { opacity: .55; }
.polaroid.mini { width: 120px; cursor: default; }
.photo-side { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; padding-top: 4px; }
.photo-side .dim { color: var(--text-dim); font-size: 12px; line-height: 1.55; }
.change { cursor: pointer; padding: 8px 14px; font-size: 13px; }

.kind-thumb { flex: 0 0 40px; height: 48px; display: grid; place-items: center; border-radius: 4px; overflow: hidden;
  background: var(--frame-bg, linear-gradient(142deg, #a8792a 0%, #e9c878 18%, #f6e2a6 32%, #c89a45 48%, #ecd08a 66%, #b88a36 82%, #d9b462 100%)); padding: 3px 3px 9px; box-shadow: 0 4px 12px rgba(0, 0, 0, .35); transform: rotate(-4deg); }
.kind-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.kind-thumb.up { color: var(--frame-ink, #4a3a22); font-size: 20px; padding: 3px; }

.frames { display: flex; gap: 10px; flex-wrap: wrap; }
.frame-opt { display: flex; align-items: center; gap: 10px; padding: 8px 16px 8px 10px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--glass-border); background: rgba(255, 255, 255, .45); font-size: 14px; color: var(--text-dim); transition: .2s; }
.frame-opt:hover { color: var(--text); border-color: rgba(190, 40, 30, .4); }
.frame-opt.selected { color: var(--text); border-color: var(--brand); background: rgba(190, 40, 30, .12); box-shadow: 0 0 18px rgba(190, 40, 30, .16); }
.frame-opt:focus-within { outline: 2px solid var(--brand); outline-offset: 2px; }
.frame-swatch { width: 26px; height: 32px; padding: 3px 3px 8px; border-radius: 2px; background: var(--frame-bg);
  box-shadow: 0 3px 8px rgba(0, 0, 0, .4), inset 0 0 0 1px rgba(255, 244, 205, .25); transform: rotate(-5deg); }
.frame-swatch i { display: block; width: 100%; height: 100%; background: #4a1512; }

.preset-row { display: flex; gap: 16px; align-items: flex-start; }
.preview-card { width: 132px; cursor: default; }
.presets { flex: 1; display: grid; grid-template-columns: repeat(6, 1fr); gap: 7px; max-height: 236px; overflow-y: auto; padding: 3px; }
.preset { position: relative; aspect-ratio: 3 / 4; border-radius: 8px; overflow: hidden; cursor: pointer;
  border: 1px solid var(--glass-border); transition: transform .2s var(--ease), box-shadow .2s, border-color .2s; }
.preset img { width: 100%; height: 100%; object-fit: cover; display: block; opacity: .78; transition: opacity .2s; }
.preset:hover { transform: translateY(-2px); }
.preset:hover img, .preset.selected img { opacity: 1; }
.preset.selected { border-color: var(--brand); box-shadow: 0 0 0 2px var(--brand), 0 0 18px rgba(190, 40, 30, .45); }
.preset.selected::after { content: '✓'; position: absolute; right: 4px; top: 4px; width: 18px; height: 18px; border-radius: 50%;
  display: grid; place-items: center; font-size: 11px; font-weight: 700; color: #fff6e8; background: var(--brand); }
.preset:focus-within { outline: 2px solid var(--brand); outline-offset: 2px; }

.submit { width: 100%; padding: 14px; font-size: 16px; margin-top: 4px; }
.spinner { width: 16px; height: 16px; border: 2px solid rgba(255, 255, 255, .35); border-top-color: #fff; border-radius: 50%; animation: spin .8s linear infinite; }

/* success */
.success { text-align: center; }
.hanging { display: grid; place-items: center; margin: 0 auto 6px; animation: drop .9s cubic-bezier(.2, 1.4, .4, 1) both, swing 2.6s 0.9s ease-in-out infinite; transform-origin: top center; }
.hanging::before { content: ''; display: block; width: 2px; height: 30px; background: linear-gradient(transparent, var(--brand)); }
.check { width: 46px; height: 46px; margin: 0 auto 10px; border-radius: 50%; display: grid; place-items: center; font-size: 26px; font-weight: 700; color: #fff6e8; background: linear-gradient(115deg, #d9402f, #b3201c); box-shadow: 0 0 30px rgba(190, 40, 30, .45); animation: pop .5s .5s cubic-bezier(.2, 1.6, .4, 1) both; }
.demo { font-size: 12.5px; color: #9a4a00; margin: -12px 0 14px; }
.preview { max-height: 240px; overflow-y: auto; text-align: left; background: rgba(255, 255, 255, .5); border-radius: 12px; padding: 10px 14px; margin-bottom: 18px; font-size: 14px; }
.preview p { margin: 6px 0; display: flex; gap: 10px; white-space: pre-wrap; word-break: break-word; }
.preview b { flex: 0 0 38px; color: var(--brand); font-size: 12px; padding-top: 2px; }
.closed { text-align: center; }
.closed-mark { font-size: 40px; line-height: 1; color: var(--brand); margin-bottom: 14px; }
.closed .sub { margin-bottom: 22px; }
.actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.burst { position: absolute; left: 50%; top: 90px; pointer-events: none; }
.burst i { position: absolute; width: 8px; height: 8px; border-radius: 2px; background: color-mix(in srgb, #d2302c, #f0b44c calc(var(--i) * 7%));
  animation: burst 1.2s .3s cubic-bezier(.1, .8, .3, 1) both; --a: calc(var(--i) * 25.7deg); }

.flip-enter-active, .flip-leave-active { transition: all .4s ease; }
.flip-enter-from { opacity: 0; transform: rotateY(-25deg) scale(.95); }
.flip-leave-to { opacity: 0; transform: rotateY(25deg) scale(.95); }

@keyframes swing { 0%, 100% { transform: rotate(-7deg); } 50% { transform: rotate(7deg); } }
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes drop { from { transform: translateY(-120px); opacity: 0; } }
@keyframes pop { from { transform: scale(0); } }
@keyframes burst {
  from { transform: rotate(var(--a)) translateY(0) scale(1); opacity: 1; }
  to { transform: rotate(var(--a)) translateY(-150px) scale(.3) rotate(200deg); opacity: 0; }
}
@media (max-width: 480px) {
  .card { padding: 22px 16px; }
  .kinds { grid-template-columns: 1fr; }
  .polaroid { width: 128px; }
  .preset-row { flex-direction: column; align-items: center; }
  .presets { grid-template-columns: repeat(4, 1fr); max-height: 260px; width: 100%; }
  h1 { font-size: 22px; }
}
</style>
