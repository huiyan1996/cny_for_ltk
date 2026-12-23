/**
 * The wishes are written for one person, called LatteKim in Chinese and English, ลาเต้คิม in Thai (fans also write 拿铁金姐).
 * Machine translation spells it many ways (Sister Latte Jin, 拉特金, 拿铁金兄弟, ลาเต้จิน …), so every
 * translation is corrected afterwards to the one spelling each language should use.
 *
 * The visitor's own original text is never changed, and nothing is corrected unless the original
 * names the person: "latte" and 拿铁 are also just coffee.
 */
export const NAME = { zh: 'LatteKim', en: 'LatteKim', th: 'ลาเต้คิม' };

// does the original text name the person (in any of the languages / common spellings)?
const MENTION = /拿铁\s*金|latte[\s-]*kim|ลา(?:เต้|เต|ตเต้|ตเต)\s*คิม/i;
// … or use the short form (金姐 / พี่คิม / P'Kim)?
const MENTION_SHORT = /金姐|พี่\s*คิม|\bp['’]?\s?kim\b/i;

const FULL = {
  zh: /(?:拿铁|拉特|拉提|拉泰|拉蒂|莱特|latte)[\s·・-]*(?:金|基姆|kim)(?:姐(?!姐))?(?:\s*(?:姐姐|哥哥|兄弟|大哥|姐|哥))?/gi,
  en: /(?:\b(?:sister|brother|sis|bro|miss|ms\.?|mr\.?)\s+)?\blatt?e[\s-]*(?:kim|jin|golden|gold)(?:[\s-]*(?:jie|sister))?\b/gi,
  th: /(?:แลตเต้|แลตเต|ลาเต้|ลาตเต้|ลาตเต|ลาเต|ลัตเต้|ลัตเต|latte)[\s-]*(?:คิม|จิน|กิม|ทอง|kim)/gi,
};
const SHORT = {
  zh: [/金(?:姐姐|哥哥|兄弟|大哥|姐|哥)/g, 'LatteKim'],
  en: [/\b(?:(?:sister|brother|sis|bro)\s+(?:jin|kim)|jin\s?jie)\b/gi, 'Kim'],
  th: [/พี่(?:สาว|ชาย)?\s*(?:จิน|กิม)/g, 'พี่คิม'],
};

/** Correct the name in one translated text. */
export function fixName(text, lang, original = '') {
  if (typeof text !== 'string' || !text || !NAME[lang]) return text;
  let out = text;
  const full = MENTION.test(original);
  if (full) out = out.replace(FULL[lang], NAME[lang]);
  if (full || MENTION_SHORT.test(original)) out = out.replace(...SHORT[lang]);
  return out;
}

/**
 * Correct the name in every translation of a wish's content.
 * A translation that is just the original text (same language, or translation failed) is left alone.
 */
export function fixNames(content) {
  if (!content || typeof content !== 'object') return content;
  const original = content.original || '';
  const out = { ...content };
  for (const lang of ['zh', 'en', 'th']) {
    if (typeof out[lang] === 'string' && out[lang] !== original) out[lang] = fixName(out[lang], lang, original);
  }
  return out;
}
