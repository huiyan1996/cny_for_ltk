<script setup>
import { computed } from 'vue';
import { useI18n } from '../i18n/index.js';
import { qualitySetting, isLowSpec, cycleQuality } from '../perf.js';
import { musicOn, playing, toggleMusic } from '../music.js';
import { PREVIEW_ONLY } from '../constants.js';
const { t, locale, setLocale, LOCALES } = useI18n();

const qualityLabel = computed(() =>
  qualitySetting.value === 'auto' && isLowSpec.value ? t('perf.autoLow') : t('perf.' + qualitySetting.value)
);

const musicTitle = computed(() => (musicOn.value ? t('music.turnOff') : t('music.turnOn')));
</script>

<template>
  <header class="app-header">
    <RouterLink to="/" class="brand">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 2.5v2.5M8.5 5h7M8.5 17h7M12 17v4.5M9.5 17v3M14.5 17v3" /><ellipse cx="12" cy="11" rx="8.5" ry="6" /><path d="M12 5c-4 3-4 9 0 12M12 5c4 3 4 9 0 12" />
        </svg>
      </span>
      <span class="brand-text">{{ t('brand') }}<small>LATTEKIM-CNFC LUNAR NEW YEAR PROJECT</small></span>
    </RouterLink>

    <nav class="nav glass">
      <RouterLink to="/" class="nav-link" exact-active-class="active">🧨 <span>{{ t('nav.home') }}</span></RouterLink>
      <RouterLink v-if="!PREVIEW_ONLY" to="/submit" class="nav-link" active-class="active">✍️ <span>{{ t('nav.submit') }}</span></RouterLink>
    </nav>

    <div class="music glass" :class="{ on: musicOn, playing }">
      <button
        class="m-toggle"
        data-music-toggle
        :aria-pressed="musicOn"
        :aria-label="musicOn ? t('music.turnOff') : t('music.turnOn')"
        :title="musicTitle"
        @click="toggleMusic"
      >
        <span v-if="musicOn" class="eq" aria-hidden="true"><i /><i /><i /><i /></span>
        <span v-else class="m-off" aria-hidden="true">🔇</span>
        <span class="m-txt">{{ musicOn ? (playing ? t('music.label') : t('music.waiting')) : t('music.label') }}</span>
      </button>
    </div>

    <button class="quality glass" :class="{ low: isLowSpec }" :title="t('perf.hint')" @click="cycleQuality">
      <span class="q-ico">{{ isLowSpec ? '🔋' : '✨' }}</span>
      <span class="q-txt">{{ t('perf.label') }}: {{ qualityLabel }}</span>
    </button>

    <div class="lang glass" role="group" aria-label="Language">
      <button
        v-for="l in LOCALES"
        :key="l.code"
        :class="{ active: locale === l.code }"
        :aria-pressed="locale === l.code"
        @click="setLocale(l.code)"
      >{{ l.label }}</button>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  position: fixed; inset: 0 0 auto 0; z-index: 50;
  display: flex; align-items: center; gap: 12px;
  padding: 14px 18px; pointer-events: none;
}
.app-header > * { pointer-events: auto; }
.brand { display: flex; align-items: center; gap: 13px; text-decoration: none; margin-right: auto; color: #7d1a17; transition: color .6s ease; }
/* over the night sky / behind an open letter */
:global(body.sky-night .app-header .brand), :global(body.letter-open .app-header .brand) { color: #ffe9cf; }
.brand-mark {
  display: grid; place-items: center; width: 36px; aspect-ratio: 1; margin-inline: 5px 4px; transform: rotate(45deg);
  border-radius: 9px; border: 1px solid currentColor; color: inherit; background: rgba(255, 248, 238, .35);
}
.brand-mark svg { width: 19px; height: 19px; transform: rotate(-45deg); }
.brand-text { font-family: var(--serif); font-size: 16px; letter-spacing: .12em; line-height: 1.1; }
.brand-text small { display: block; margin-top: 4px; opacity: .75; font: 9px/1.1 system-ui, sans-serif; letter-spacing: .14em; }
.nav { display: flex; padding: 4px; border-radius: 999px; gap: 2px; }
.nav-link { padding: 7px 14px; border-radius: 999px; text-decoration: none; font-size: 14px; color: var(--text-dim); transition: .2s; }
.nav-link:hover { color: var(--text); }
.nav-link.active { background: rgba(190, 40, 30, .16); color: #a81d18; }
.quality { display: flex; align-items: center; gap: 6px; padding: 8px 13px; border-radius: 999px; font-size: 13px; color: var(--text-dim); border: 1px solid var(--glass-border); }
.quality:hover { color: var(--text); }
.quality.low { color: #1d6b45; }
.music { display: flex; align-items: center; border-radius: 999px; border: 1px solid var(--glass-border); overflow: hidden; }
.music button { border: 0; background: transparent; color: var(--text-dim); font-size: 13px; }
.music button:hover { color: var(--text); }
.m-toggle { display: flex; align-items: center; gap: 8px; padding: 8px 13px; max-width: 220px; }
.music.on .m-toggle { color: #a81d18; }
.m-txt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.m-off { font-size: 14px; }
/* tiny equaliser: animates only while sound is actually playing */
.eq { display: flex; align-items: flex-end; gap: 2px; height: 14px; }
.eq i { width: 3px; height: 4px; border-radius: 1px; background: var(--brand); }
.music.playing .eq i { animation: eq 1s ease-in-out infinite; }
.music.playing .eq i:nth-child(2) { animation-delay: -.4s; }
.music.playing .eq i:nth-child(3) { animation-delay: -.7s; }
.music.playing .eq i:nth-child(4) { animation-delay: -.2s; }
@keyframes eq { 0%, 100% { height: 4px; } 50% { height: 14px; } }
.lang { display: flex; padding: 4px; border-radius: 999px; }
.lang button { border: 0; background: transparent; padding: 6px 11px; border-radius: 999px; font-size: 13px; color: var(--text-dim); }
.lang button.active { background: rgba(190, 40, 30, .18); color: #a81d18; box-shadow: inset 0 0 0 1px rgba(190, 40, 30, .46); }
@media (max-width: 1080px) { /* tablets too: icons only, so nothing wraps */
  .app-header { padding: 10px; gap: 6px; flex-wrap: wrap; }
  .brand-text { display: none; }
  .nav-link span { display: none; }
  .nav-link { padding: 7px 10px; }
  .q-txt, .m-txt { display: none; }
  .m-toggle { padding: 8px 10px; }
  .quality { padding: 8px 10px; }
}
</style>
