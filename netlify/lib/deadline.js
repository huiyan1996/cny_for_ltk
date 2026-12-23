/** Public submissions close at 2027-02-05 12:00 (GMT+8), New Year's Eve. Admin functions are not affected.
 *  Keep in step with src/deadline.js. */
export const SUBMIT_DEADLINE = Date.parse('2027-02-05T12:00:00+08:00');

export const isSubmitOpen = (now = Date.now()) => now < SUBMIT_DEADLINE;
