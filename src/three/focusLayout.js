/**
 * Where a focused wish and its letter go on wide screens: side by side, centred as one pair
 * (item on the left, letter on the right). Shared by the 3D scene (places the item) and the
 * firework view (places the letter) so the two always line up.
 *
 * Returns null on phones / portrait screens: there the item sits high and the letter is a
 * bottom sheet (see WishModal's media query, which uses the same breakpoints).
 */
export const LETTER_W = 440;
const ITEM_ASPECT = 0.76; // polaroid card width / height

export function focusLayout(W, H) {
  if (W <= 720 || W / H <= 0.9) return null;
  const letterW = Math.min(LETTER_W, W - 24);
  const gap = Math.round(Math.min(64, Math.max(28, W * 0.035)));
  let itemH = H * 0.52;
  let itemW = itemH * ITEM_ASPECT;
  const maxItemW = W - 64 - gap - letterW;
  if (itemW > maxItemW) {
    itemW = Math.max(150, maxItemW);
    itemH = itemW / ITEM_ASPECT;
  }
  const left = Math.max(20, (W - itemW - gap - letterW) / 2);
  return { itemCx: left + itemW / 2, itemH, letterLeft: left + itemW + gap, letterW };
}
