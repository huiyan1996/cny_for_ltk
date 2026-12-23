import { ref } from 'vue';

/** Letters close at 2027-02-05 12:00 (GMT+8), New Year's Eve. Keep in step with netlify/lib/deadline.js. */
export const SUBMIT_DEADLINE = Date.parse('2027-02-05T12:00:00+08:00');

export const isSubmitOpen = () => Date.now() < SUBMIT_DEADLINE;

/** Reactive flag: flips to false once at the deadline (a single timer, no polling). */
export const submitOpen = ref(isSubmitOpen());
if (submitOpen.value) {
  const wait = SUBMIT_DEADLINE - Date.now();
  // setTimeout caps at ~24.8 days; beyond that the page will be reloaded long before
  if (wait < 2 ** 31 - 1) setTimeout(() => { submitOpen.value = false; }, wait + 50);
}
