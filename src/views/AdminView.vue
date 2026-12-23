<script setup>
/**
 * /admin — hidden wish manager (not linked from the menu).
 * Password login → paginated list with search, multi-select + bulk delete,
 * review tabs (new wishes wait as 'pending' until approved into the public firework),
 * per-row edit (everything except the submit date) and delete, and adding a polaroid by hand
 * (letters sent to an admin privately: no deadline / minimum length, goes straight into the firework).
 * All wish text is rendered with {{ }} / v-model only (auto-escaped).
 */
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useI18n } from '../i18n/index.js';
import { LIMITS, PRESETS } from '../constants.js';
import { DEFAULT_FRAME, frameOf, frameStyle } from '../frames.js';
import { adminToken, login, logout, listWishes, updateWish, deleteWishes, moderateWishes, retranslate, createWish, AdminError } from '../api/admin.js';
import { uploadPhoto, ApiError } from '../api/wishes.js';
import AdminPhotoPicker from '../components/AdminPhotoPicker.vue';

const { t, locale } = useI18n();
const errText = (e) => t('admin.err.' + (e instanceof AdminError ? e.code : 'server_error'));

/* ------------------------------------------------------------------ login */
const password = ref('');
const loggingIn = ref(false);
const loginError = ref('');
async function doLogin() {
  if (!password.value || loggingIn.value) return;
  loggingIn.value = true;
  loginError.value = '';
  try {
    await login(password.value);
    password.value = '';
  } catch (e) {
    loginError.value = errText(e);
  } finally {
    loggingIn.value = false;
  }
}
function doLogout() {
  logout();
  items.value = [];
}

/* ------------------------------------------------------------------ list */
const items = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = 50;
const q = ref('');
const loading = ref(false);
const listError = ref('');
const selected = ref([]); // ids on the current page
const expanded = ref(new Set());
const statusTab = ref('pending'); // 'pending' | 'approved' | 'all'
const pendingCount = ref(0);

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));
const allSelected = computed(() => items.value.length > 0 && selected.value.length === items.value.length);

async function load() {
  if (!adminToken.value) return;
  loading.value = true;
  listError.value = '';
  try {
    const r = await listWishes({ page: page.value, pageSize, q: q.value.trim(), status: statusTab.value === 'all' ? '' : statusTab.value });
    items.value = r.items;
    total.value = r.total;
    pendingCount.value = r.pendingCount || 0;
    if (!r.items.length && page.value > 1 && r.total > 0) { page.value = Math.ceil(r.total / pageSize); return load(); }
  } catch (e) {
    listError.value = errText(e);
  } finally {
    loading.value = false;
    selected.value = selected.value.filter((id) => items.value.some((w) => w._id === id));
  }
}

let searchTimer = 0;
watch(q, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { page.value = 1; selected.value = []; load(); }, 300);
});
watch(statusTab, () => { page.value = 1; selected.value = []; load(); });
watch(page, () => { selected.value = []; expanded.value = new Set(); });
watch(adminToken, (tok) => { if (tok) load(); });

function toggleAll() {
  selected.value = allSelected.value ? [] : items.value.map((w) => w._id);
}
function toggleOne(id) {
  selected.value = selected.value.includes(id) ? selected.value.filter((x) => x !== id) : [...selected.value, id];
}
function toggleExpand(id) {
  const s = new Set(expanded.value);
  s.has(id) ? s.delete(id) : s.add(id);
  expanded.value = s;
}
function goPage(p) {
  if (p < 1 || p > pageCount.value || p === page.value) return;
  page.value = p;
  load();
}

const dateFmt = (iso) => {
  if (!iso) return '';
  const tag = { zh: 'zh-CN', en: 'en-GB', th: 'th-TH' }[locale.value];
  return new Date(iso).toLocaleString(tag, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** rows shown in the message cell: the original (only if it isn't zh/en/th) + the three languages */
const msgRows = (w) => {
  const c = w.content || {};
  const rows = [];
  if (!['zh', 'en', 'th'].includes(w.originalLang) && c.original) rows.push({ k: 'original', label: t('admin.original'), text: c.original });
  rows.push({ k: 'zh', label: '中文', text: c.zh }, { k: 'en', label: 'EN', text: c.en }, { k: 'th', label: 'ไทย', text: c.th });
  return rows.map((r) => ({ ...r, isOriginal: r.k === w.originalLang }));
};

/* ------------------------------------------------------------------ toast */
const toast = ref(null);
let toastTimer = 0;
function showToast(text, kind = 'ok') {
  toast.value = { text, kind, id: Date.now() };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.value = null), 2600);
}

/* ------------------------------------------------------------------ delete */
const deleting = ref(false);
async function removeIds(ids, confirmText) {
  if (!ids.length || deleting.value || !window.confirm(confirmText)) return;
  deleting.value = true;
  try {
    const n = await deleteWishes(ids);
    showToast(t('admin.deleted', { n }));
    selected.value = selected.value.filter((id) => !ids.includes(id));
    await load();
  } catch (e) {
    showToast(errText(e), 'err');
  } finally {
    deleting.value = false;
  }
}
const deleteOne = (w) => removeIds([w._id], t('admin.confirmDelete', { name: w.nickname }));
const deleteSelected = () => removeIds([...selected.value], t('admin.confirmDeleteMany', { n: selected.value.length }));

/* ------------------------------------------------------------------ review */
const moderating = ref(false);
async function setStatus(ids, status) {
  if (!ids.length || moderating.value) return;
  moderating.value = true;
  try {
    const n = await moderateWishes(ids, status);
    showToast(t(status === 'approved' ? 'admin.approvedN' : 'admin.unpublishedN', { n }));
    selected.value = selected.value.filter((id) => !ids.includes(id));
    await load();
  } catch (e) {
    showToast(errText(e), 'err');
  } finally {
    moderating.value = false;
  }
}
const approveSelected = () => setStatus(items.value.filter((w) => selected.value.includes(w._id) && w.status === 'pending').map((w) => w._id), 'approved');
const selectedPending = computed(() => items.value.filter((w) => selected.value.includes(w._id) && w.status === 'pending').length);

/* ------------------------------------------------------------------ edit */
const editing = ref(null); // the wish being edited (original object)
const form = reactive({ nickname: '', originalLang: 'zh', frame: 'gold', content: { original: '', zh: '', en: '', th: '' } });
const formErrors = ref({});
const saving = ref(false);
const translating = ref(false);
const formNote = ref('');
const editPhoto = reactive({ kind: 'current', preset: PRESETS[0].id, blob: null });
const editPhase = ref(''); // '' | 'uploading' | 'saving'
let snapshot = '';

const LANGS = ['zh', 'en', 'th', 'other'];
const dirty = computed(() => editing.value && (JSON.stringify(form) !== snapshot || editPhoto.kind !== 'current'));

function openEdit(w) {
  editing.value = w;
  Object.assign(form, {
    nickname: w.nickname || '',
    originalLang: LANGS.includes(w.originalLang) ? w.originalLang : 'other',
    frame: frameOf(w.frame).id,
    content: { original: '', zh: '', en: '', th: '', ...w.content },
  });
  snapshot = JSON.stringify(form);
  Object.assign(editPhoto, { kind: w.photo ? 'current' : 'preset', preset: PRESETS[0].id, blob: null });
  formErrors.value = {};
  formNote.value = '';
}
function closeEdit(force = false) {
  if (!force && dirty.value && !window.confirm(t('admin.unsaved'))) return;
  editing.value = null;
}
async function doRetranslate() {
  if (translating.value || Array.from(form.content.original.trim()).length < 2) return;
  translating.value = true;
  formNote.value = '';
  try {
    const r = await retranslate(form.content.original);
    form.content.zh = r.content.zh;
    form.content.en = r.content.en;
    form.content.th = r.content.th;
    if (LANGS.includes(r.originalLang)) form.originalLang = r.originalLang;
    formNote.value = t('admin.translated');
  } catch (e) {
    formNote.value = errText(e);
  } finally {
    translating.value = false;
  }
}
async function save() {
  if (saving.value) return;
  formErrors.value = {};
  if (editPhoto.kind === 'photo' && !editPhoto.blob) { formErrors.value = { photo: 'required' }; return; }
  saving.value = true;
  try {
    if (editPhoto.kind === 'photo') editPhase.value = 'uploading';
    const photo = await photoPayload(editPhoto);
    editPhase.value = 'saving';
    const updated = await updateWish(editing.value._id, { ...JSON.parse(JSON.stringify(form)), ...(photo ? { photo } : {}) });
    const i = items.value.findIndex((w) => w._id === updated._id);
    if (i >= 0) items.value[i] = updated;
    showToast(t('admin.saved'));
    closeEdit(true);
  } catch (e) {
    if (e instanceof AdminError && e.code === 'validation') {
      formErrors.value = e.fields;
      if (e.fields.photo) uploads.delete(editPhoto.blob); // signature rejected: upload again next time
    } else if (e instanceof ApiError) formErrors.value = { photo: e.code === 'photo_invalid' ? 'invalid' : 'upload_failed' };
    else showToast(errText(e), 'err');
    if (e instanceof AdminError && e.code === 'not_found') { closeEdit(true); load(); }
  } finally {
    saving.value = false;
    editPhase.value = '';
  }
}
const fieldErr = (k) => (formErrors.value[k] ? t('admin.err.' + formErrors.value[k]) : '');
const len = (s) => Array.from(s || '').length;

/* ------------------------------------------------------------------ photos (add + edit) */
const uploads = new WeakMap(); // blob → /api/upload result, so a failed save doesn't upload the same photo twice
/** { kind, preset, blob } from AdminPhotoPicker → the photo field the API wants (undefined = keep the current one) */
async function photoPayload({ kind, preset, blob }) {
  if (kind === 'preset') return { preset };
  if (kind !== 'photo') return undefined;
  let r = uploads.get(blob);
  if (!r) { r = await uploadPhoto(blob, { token: adminToken.value }); uploads.set(blob, r); }
  if (r.demo) throw new AdminError('no_backend', 0);
  return { url: r.url, sig: r.sig, key: r.key };
}

/* ------------------------------------------------------------------ add a polaroid */
const adding = ref(false);
const addForm = reactive({ nickname: '', message: '', kind: 'preset', preset: PRESETS[0].id, frame: DEFAULT_FRAME, blob: null });
const addErrors = ref({});
const addBusy = ref(''); // '' | 'uploading' | 'saving'
const addDirty = computed(() => !!(addForm.nickname.trim() || addForm.message.trim() || addForm.blob));

function openAdd() {
  Object.assign(addForm, { nickname: '', message: '', kind: 'preset', preset: PRESETS[0].id, frame: DEFAULT_FRAME, blob: null });
  addErrors.value = {};
  adding.value = true;
}
function closeAdd(force = false) {
  if (addBusy.value) return;
  if (!force && addDirty.value && !window.confirm(t('admin.unsaved'))) return;
  adding.value = false;
}
async function saveAdd() {
  if (addBusy.value) return;
  const errs = {};
  if (!addForm.nickname.trim()) errs.nickname = 'required';
  if (!addForm.message.trim()) errs.message = 'required';
  if (addForm.kind === 'photo' && !addForm.blob) errs.photo = 'required';
  addErrors.value = errs;
  if (Object.keys(errs).length) return;
  try {
    if (addForm.kind === 'photo') addBusy.value = 'uploading';
    const photo = await photoPayload(addForm);
    addBusy.value = 'saving';
    const wish = await createWish({ nickname: addForm.nickname.trim(), message: addForm.message.trim(), frame: addForm.frame, photo });
    addBusy.value = '';
    closeAdd(true);
    showToast(t('admin.added', { name: wish.nickname }));
    if (statusTab.value === 'pending') statusTab.value = 'approved'; // the watcher reloads
    else { page.value = 1; await load(); }
  } catch (e) {
    if (e instanceof AdminError && e.code === 'validation') {
      addErrors.value = e.fields;
      if (e.fields.photo) uploads.delete(addForm.blob);
    } else if (e instanceof ApiError) {
      addErrors.value = { photo: e.code === 'photo_invalid' ? 'invalid' : 'upload_failed' };
    } else showToast(errText(e), 'err');
  } finally {
    addBusy.value = '';
  }
}
const addErr = (k) => (addErrors.value[k] ? t('admin.err.' + addErrors.value[k]) : '');

/* ------------------------------------------------------------------ page setup */
function onKey(e) {
  if (e.key === 'Escape' && editing.value) closeEdit();
  else if (e.key === 'Escape' && adding.value) closeAdd();
}
let robots = null;
onMounted(() => {
  robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex, nofollow';
  document.head.appendChild(robots);
  window.addEventListener('keydown', onKey);
  load();
});
onBeforeUnmount(() => {
  robots?.remove();
  window.removeEventListener('keydown', onKey);
  clearTimeout(searchTimer);
  clearTimeout(toastTimer);
});
</script>

<template>
  <main class="admin">
    <!-- ===================== login ===================== -->
    <form v-if="!adminToken" class="login glass" @submit.prevent="doLogin">
      <div class="lock">🔐</div>
      <h1>{{ t('admin.loginTitle') }}</h1>
      <p class="dim">{{ t('admin.loginHint') }}</p>
      <input
        v-model="password"
        type="password"
        autocomplete="current-password"
        :placeholder="t('admin.password')"
        :aria-label="t('admin.password')"
        autofocus
      />
      <p v-if="loginError" class="err">{{ loginError }}</p>
      <button class="btn btn-gold" type="submit" :disabled="loggingIn || !password">
        {{ loggingIn ? t('admin.loggingIn') : t('admin.login') }}
      </button>
    </form>

    <!-- ===================== manager ===================== -->
    <section v-else class="panel glass">
      <header class="top">
        <h1>{{ t('admin.title') }} <small>{{ t('admin.total', { n: total }) }}</small></h1>
        <div class="top-actions">
          <button class="btn btn-gold" @click="openAdd">＋ {{ t('admin.add') }}</button>
          <button class="btn" :disabled="loading" @click="load">↻ {{ t('admin.refresh') }}</button>
          <button class="btn" @click="doLogout">{{ t('admin.logout') }}</button>
        </div>
      </header>

      <nav class="tabs" role="tablist">
        <button v-for="k in ['pending', 'approved', 'all']" :key="k" role="tab" :aria-selected="statusTab === k" :class="{ active: statusTab === k }" @click="statusTab = k">
          {{ t('admin.tab' + k[0].toUpperCase() + k.slice(1)) }}
          <b v-if="k === 'pending' && pendingCount" class="badge">{{ pendingCount }}</b>
        </button>
      </nav>

      <div class="toolbar">
        <input v-model="q" class="search" type="search" :placeholder="t('admin.search')" />
        <span v-if="selected.length" class="sel">{{ t('admin.selected', { n: selected.length }) }}</span>
        <button v-if="statusTab !== 'approved'" class="btn btn-gold" :disabled="!selectedPending || moderating" @click="approveSelected">
          ✓ {{ t('admin.approveSelected') }}<template v-if="selectedPending"> ({{ selectedPending }})</template>
        </button>
        <button class="btn btn-primary" :disabled="!selected.length || deleting" @click="deleteSelected">
          🗑 {{ t('admin.deleteSelected') }}<template v-if="selected.length"> ({{ selected.length }})</template>
        </button>
      </div>

      <p v-if="listError" class="err block">{{ listError }}</p>

      <div class="table" :class="{ busy: loading }">
        <div class="row head">
          <label class="cb" :title="t('admin.selectAll')">
            <input type="checkbox" :checked="allSelected" :indeterminate.prop="selected.length > 0 && !allSelected" :disabled="!items.length" @change="toggleAll" />
          </label>
          <span class="m-only">{{ t('admin.selectAll') }}</span>
          <span>{{ t('admin.colDate') }}</span>
          <span>{{ t('admin.colName') }}</span>
          <span>{{ t('admin.colMessage') }}</span>
          <span class="right">{{ t('admin.colActions') }}</span>
        </div>

        <div v-for="w in items" :key="w._id" class="row" :class="{ checked: selected.includes(w._id) }">
          <label class="cb"><input type="checkbox" :checked="selected.includes(w._id)" @change="toggleOne(w._id)" /></label>
          <span class="date">
            {{ dateFmt(w.createdAt) }}
            <em v-if="w.updatedAt" class="edited" :title="dateFmt(w.updatedAt)">✎ {{ t('admin.edited') }}</em>
          </span>
          <span class="name">
            <a v-if="w.photo" class="thumb" :style="frameStyle(w.frame)" :href="w.photo.src" target="_blank" rel="noopener" :title="t('admin.photo')"><img :src="w.photo.src" alt="" loading="lazy" /></a>
            <span v-else class="thumb none" />
            <b>{{ w.nickname }}</b>
            <em class="status" :class="w.status">{{ t(w.status === 'pending' ? 'admin.statusPending' : 'admin.statusApproved') }}</em>
          </span>
          <div class="msgs" :class="{ open: expanded.has(w._id) }">
            <p v-for="r in msgRows(w)" :key="r.k">
              <i :class="{ orig: r.isOriginal }">{{ r.label }}</i><span>{{ r.text }}</span>
            </p>
            <button v-if="msgRows(w).some((r) => len(r.text) > 60)" class="link" @click="toggleExpand(w._id)">
              {{ expanded.has(w._id) ? t('admin.collapse') : t('admin.expand') }}
            </button>
          </div>
          <span class="acts">
            <button v-if="w.status === 'pending'" class="btn sm approve" :disabled="moderating" @click="setStatus([w._id], 'approved')">✓ {{ t('admin.approve') }}</button>
            <button v-else class="btn sm" :disabled="moderating" @click="setStatus([w._id], 'pending')">↓ {{ t('admin.unpublish') }}</button>
            <button class="btn sm" @click="openEdit(w)">✎ {{ t('admin.edit') }}</button>
            <button class="btn sm danger" :disabled="deleting" @click="deleteOne(w)">🗑 {{ t('admin.delete') }}</button>
          </span>
        </div>

        <p v-if="!loading && !items.length && !listError" class="empty">{{ q ? t('admin.noResults') : statusTab === 'pending' ? t('admin.emptyPending') : t('admin.empty') }}</p>
      </div>

      <nav v-if="pageCount > 1" class="pager">
        <button class="btn sm" :disabled="page <= 1" @click="goPage(page - 1)">‹ {{ t('admin.prev') }}</button>
        <span>{{ t('admin.page', { n: page, total: pageCount }) }}</span>
        <button class="btn sm" :disabled="page >= pageCount" @click="goPage(page + 1)">{{ t('admin.next') }} ›</button>
      </nav>
    </section>

    <!-- ===================== edit dialog (teleported: must sit above the fixed site header) ===================== -->
    <Teleport to="body">
    <Transition name="fade">
      <div v-if="editing" class="overlay" @mousedown.self="closeEdit()">
        <form class="dialog glass" role="dialog" aria-modal="true" @submit.prevent="save">
          <header class="dlg-head">
            <h2>{{ t('admin.editTitle') }}</h2>
            <button type="button" class="btn btn-icon" :aria-label="t('admin.cancel')" @click="closeEdit()">✕</button>
          </header>
          <p class="dim small">🗓 {{ t('admin.submittedAt', { date: dateFmt(editing.createdAt) }) }}</p>

          <div class="grid2">
            <label class="field">
              <span>{{ t('admin.colName') }} <em>{{ len(form.nickname) }}/{{ LIMITS.nickname }}</em></span>
              <input v-model="form.nickname" :maxlength="LIMITS.nickname" :class="{ invalid: fieldErr('nickname') }" />
              <small v-if="fieldErr('nickname')" class="err">{{ fieldErr('nickname') }}</small>
            </label>
            <label class="field">
              <span>{{ t('admin.originalLang') }}</span>
              <select v-model="form.originalLang">
                <option v-for="l in LANGS" :key="l" :value="l">{{ t('langNames.' + l) }}</option>
              </select>
            </label>
          </div>

          <div class="field">
            <span>{{ t('admin.photo') }} · {{ t('frames.admin') }}</span>
            <AdminPhotoPicker
              v-model:kind="editPhoto.kind" v-model:preset="editPhoto.preset" v-model:frame="form.frame" v-model:blob="editPhoto.blob"
              :current="editing.photo?.src || ''" :disabled="saving" @error="(c) => (formErrors = { ...formErrors, photo: c })"
            />
            <small v-if="fieldErr('photo')" class="err">{{ fieldErr('photo') }}</small>
          </div>

          <label class="field">
            <span>{{ t('admin.original') }} <em>{{ len(form.content.original) }}</em></span>
            <textarea v-model="form.content.original" rows="3" :class="{ invalid: fieldErr('original') }" />
            <small v-if="fieldErr('original')" class="err">{{ fieldErr('original') }}</small>
          </label>
          <div class="retr">
            <button type="button" class="btn sm" :disabled="translating || len(form.content.original.trim()) < 2" @click="doRetranslate">
              🌐 {{ translating ? t('admin.translating') : t('admin.retranslate') }}
            </button>
            <small class="dim">{{ formNote || t('admin.translateHint') }}</small>
          </div>

          <label v-for="k in ['zh', 'en', 'th']" :key="k" class="field">
            <span>{{ t('langNames.' + k) }} <em>{{ len(form.content[k]) }}</em></span>
            <textarea v-model="form.content[k]" rows="3" :lang="k" :class="{ invalid: fieldErr(k) }" />
            <small v-if="fieldErr(k)" class="err">{{ fieldErr(k) }}</small>
          </label>

          <footer class="dlg-foot">
            <button type="button" class="btn" @click="closeEdit()">{{ t('admin.cancel') }}</button>
            <button type="submit" class="btn btn-gold" :disabled="saving || !dirty">{{ editPhase === 'uploading' ? t('submit.uploading') : saving ? t('admin.saving') : t('admin.save') }}</button>
          </footer>
        </form>
      </div>
    </Transition>

    <!-- ===================== add-a-polaroid dialog ===================== -->
    <Transition name="fade">
      <div v-if="adding" class="overlay" @mousedown.self="closeAdd()">
        <form class="dialog glass" role="dialog" aria-modal="true" novalidate @submit.prevent="saveAdd">
          <header class="dlg-head">
            <h2>{{ t('admin.addTitle') }}</h2>
            <button type="button" class="btn btn-icon" :aria-label="t('admin.cancel')" :disabled="!!addBusy" @click="closeAdd()">✕</button>
          </header>
          <p class="dim small">{{ t('admin.addHint') }}</p>

          <label class="field">
            <span>{{ t('admin.colName') }} <em>{{ len(addForm.nickname) }}/{{ LIMITS.nickname }}</em></span>
            <input v-model="addForm.nickname" :maxlength="LIMITS.nickname" :class="{ invalid: addErr('nickname') }" @input="addErrors.nickname = ''" />
            <small v-if="addErr('nickname')" class="err">{{ addErr('nickname') }}</small>
          </label>

          <label class="field">
            <span>{{ t('admin.addMessage') }} <em>{{ len(addForm.message) }}</em></span>
            <textarea v-model="addForm.message" rows="6" :class="{ invalid: addErr('message') }" @input="addErrors.message = ''" />
            <small v-if="addErr('message')" class="err">{{ addErr('message') }}</small>
          </label>

          <div class="field">
            <span>{{ t('admin.photo') }} · {{ t('frames.admin') }}</span>
            <AdminPhotoPicker
              v-model:kind="addForm.kind" v-model:preset="addForm.preset" v-model:frame="addForm.frame" v-model:blob="addForm.blob"
              :disabled="!!addBusy" @error="(c) => (addErrors = { ...addErrors, photo: c })"
            />
            <small v-if="addErr('photo')" class="err">{{ addErr('photo') }}</small>
          </div>

          <footer class="dlg-foot">
            <button type="button" class="btn" :disabled="!!addBusy" @click="closeAdd()">{{ t('admin.cancel') }}</button>
            <button type="submit" class="btn btn-gold" :disabled="!!addBusy">
              {{ addBusy === 'uploading' ? t('submit.uploading') : addBusy === 'saving' ? t('admin.adding') : t('admin.addSave') }}
            </button>
          </footer>
        </form>
      </div>
    </Transition>

    <Transition name="fade">
      <div v-if="toast" :key="toast.id" class="toast glass" :class="toast.kind">{{ toast.text }}</div>
    </Transition>
    </Teleport>
  </main>
</template>

<style scoped>
.admin {
  position: fixed; inset: 0; overflow-y: auto; padding: 84px 20px 40px;
  background: linear-gradient(#fef6ee, #f6dcc9 45%, #efa370);
}
.dim { color: var(--text-dim); }
.small { font-size: 12.5px; }
.err { color: #b3120c; font-size: 13px; margin: 6px 0 0; }
.err.block { margin: 0 0 12px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
input, textarea, select {
  width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, .6); color: var(--text); outline: none; font: inherit;
}
input:focus, textarea:focus, select:focus { border-color: var(--brand); box-shadow: 0 0 0 3px rgba(190, 40, 30, .18); }
select option { background: #fff8ee; }
textarea { resize: vertical; line-height: 1.55; }
.invalid { border-color: #d42a22 !important; }
.btn.sm { padding: 6px 12px; font-size: 13px; }
.btn.danger:hover { background: rgba(224, 40, 60, .35); }

/* login */
.login { max-width: 360px; margin: 8vh auto 0; padding: 30px 28px; text-align: center; display: grid; gap: 12px; }
.login h1 { margin: 0; font-size: 22px; }
.login p { margin: 0; }
.lock { font-size: 40px; }

/* panel */
.panel { max-width: 1200px; margin: 0 auto; padding: 22px 22px 18px; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.top h1 { margin: 0; font-size: 22px; }
.top h1 small { font-size: 13px; font-weight: 400; color: var(--text-dim); margin-left: 8px; }
.top-actions { display: flex; gap: 8px; }
.toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.search { flex: 1; min-width: 200px; }
.sel { font-size: 13px; color: var(--brand); }

.table { border: 1px solid var(--glass-border); border-radius: 12px; overflow: hidden; transition: opacity .2s; }
.table.busy { opacity: .55; pointer-events: none; }
.row {
  display: grid; grid-template-columns: 40px 150px 170px minmax(0, 1fr) 230px; gap: 12px; align-items: start;
  padding: 12px 14px; border-top: 1px solid rgba(190, 40, 30, .14);
}
.row.head { border-top: 0; background: rgba(190, 40, 30, .07); font-size: 12.5px; font-weight: 700; color: var(--text-dim); align-items: center; }
.row.checked { background: rgba(190, 40, 30, .08); }
.right { text-align: right; }
.m-only { display: none; }
.cb { display: grid; place-items: center; height: 24px; cursor: pointer; }
.cb input { width: 17px; height: 17px; accent-color: var(--brand); cursor: pointer; }
.date { font-size: 13px; color: var(--text-dim); font-variant-numeric: tabular-nums; }
.edited { display: block; font-style: normal; font-size: 11.5px; color: #2a6a9a; margin-top: 3px; }
.name { display: flex; align-items: center; gap: 8px; min-width: 0; }
.name { flex-wrap: wrap; }
.name b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status { font-style: normal; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
.status.pending { color: #1d1606; background: #eac982; }
.status.approved { color: #1d6b45; background: rgba(60, 150, 95, .18); }
.tabs { display: flex; gap: 6px; margin-bottom: 12px; flex-wrap: wrap; }
.tabs button {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 999px; font-size: 13.5px;
  border: 1px solid var(--glass-border); background: transparent; color: var(--text-dim); cursor: pointer; transition: .2s;
}
.tabs button.active { color: var(--text); background: rgba(190, 40, 30, .16); border-color: rgba(190, 40, 30, .5); }
.badge { min-width: 20px; padding: 1px 6px; border-radius: 999px; background: #e0574f; color: #fff; font-size: 11.5px; text-align: center; }
.btn.sm.approve { color: #fff6e8; background: linear-gradient(135deg, #d9402f, #b3201c); border-color: transparent; }
.thumb { flex: 0 0 auto; display: block; width: 30px; height: 36px; padding: 2px 2px 6px; background: var(--frame-bg); border-radius: 2px; }
.thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.msgs p { margin: 0 0 4px; display: flex; gap: 8px; font-size: 13.5px; line-height: 1.5; }
.msgs i { flex: 0 0 38px; font-style: normal; font-size: 11px; font-weight: 700; color: var(--text-dim); padding-top: 2px; }
.msgs i.orig { color: var(--brand); }
.msgs span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; word-break: break-word; }
.msgs.open span { display: block; -webkit-line-clamp: unset; }
.link { border: 0; background: none; padding: 0; color: var(--brand); font-size: 12px; cursor: pointer; }
.acts { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
.empty { text-align: center; color: var(--text-dim); padding: 40px 0; margin: 0; }
.pager { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 14px; font-size: 13px; color: var(--text-dim); }

/* edit dialog */
.overlay { position: fixed; inset: 0; z-index: 300; background: rgba(70, 10, 10, .55); display: grid; place-items: center; padding: 16px; }
.dialog { width: min(680px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; padding: 20px 22px; background: var(--glass-strong); }
.dlg-head { display: flex; align-items: center; justify-content: space-between; }
.dlg-head h2 { margin: 0; font-size: 19px; }
.dlg-head .btn-icon { width: 34px; height: 34px; font-size: 13px; }
.grid2 { display: grid; grid-template-columns: 1fr 180px; gap: 12px; }
.field { display: block; margin: 12px 0 0; border: 0; padding: 0; }
.field > span, .field legend { display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; margin-bottom: 6px; padding: 0; }
.field em { font-style: normal; font-weight: 400; color: var(--text-dim); font-size: 12px; }
.retr { display: flex; align-items: center; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
.dlg-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; position: sticky; bottom: -20px; padding: 12px 0 4px; background: linear-gradient(transparent, rgba(255, 249, 240, .98) 30%); }

.toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 310; padding: 10px 18px; font-size: 14px; }
.toast.err { color: #b3120c; }
.fade-enter-active, .fade-leave-active { transition: opacity .2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* phones: rows become cards */
@media (max-width: 820px) {
  .admin { padding: 76px 10px 30px; }
  .panel { padding: 16px 12px; }
  .row { grid-template-columns: 32px minmax(0, 1fr); gap: 6px 10px; }
  .row.head span:not(.m-only) { display: none; }
  .row.head .m-only { display: block; }
  .row > :not(.cb) { grid-column: 2; }
  .row .cb { grid-row: span 4; }
  .acts { justify-content: flex-start; }
  .grid2 { grid-template-columns: 1fr; }
}
</style>
