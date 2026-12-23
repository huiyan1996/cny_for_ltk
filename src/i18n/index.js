/**
 * Minimal reactive i18n (no extra dependency):
 *   const { t, locale, setLocale } = useI18n();
 *   t('home.count', { n: 3 })
 */
import { ref, watchEffect } from 'vue';
import { messages } from './messages.js';

export const LOCALES = [
  { code: 'zh', label: '中文' },
  { code: 'en', label: 'EN' },
  { code: 'th', label: 'ไทย' },
];
// Only a language the visitor picked themselves is remembered; otherwise every visit follows the
// system / browser language. (New key: the old 'wishtree.locale' was saved automatically on every
// first visit, so it does not mean the visitor chose it.)
const STORAGE_KEY = 'wishtree.lang';
localStorage.removeItem('wishtree.locale');

/** First supported language in the visitor's system / browser preference list. */
function systemLocale() {
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  for (const raw of prefs) {
    const code = String(raw).toLowerCase().split('-')[0];
    if (messages[code]) return code;
  }
  return 'en';
}

function initialLocale() {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved && messages[saved] ? saved : systemLocale();
}

export const locale = ref(initialLocale());

watchEffect(() => {
  document.documentElement.lang = locale.value;
  document.title = messages[locale.value].pageTitle;
});

function lookup(dict, key) {
  return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dict);
}

export function t(key, params) {
  let s = lookup(messages[locale.value], key) ?? lookup(messages.en, key) ?? key;
  if (typeof s === 'string' && params) {
    s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
  }
  return s;
}

export function setLocale(code) {
  if (!messages[code]) return;
  locale.value = code;
  localStorage.setItem(STORAGE_KEY, code);
}

export function useI18n() {
  return { t, locale, setLocale, LOCALES };
}
