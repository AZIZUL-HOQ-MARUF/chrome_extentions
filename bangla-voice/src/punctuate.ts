const LETTER = String.raw`(?=\p{Script=Bengali})[\p{L}\p{M}]`; // Bangla letters and vowel signs, not digits
const CLOSING = String.raw`["'”’»)\]]*`;
const SENTENCE_END = new RegExp(`^(.*${LETTER}${CLOSING})\\.(${CLOSING})$`, 'u');
const ABBREVIATIONS = new Set(['ড', 'ডা', 'মো', 'মোঃ', 'মোসা', 'মি', 'মিসেস', 'প্রফে', 'অধ্যা', 'ইঞ্জি', 'অ্যাড', 'লি', 'নং']);

/** Ends Bangla sentences with "।" instead of ".", and removes marks TinyASR adds on its own. */
export function punctuate(text: string) {
  text = text
    .replace(/।[।.…]+/g, '।') // TinyASR doesn't know "।" ends a sentence and can add its own mark after it
    .replace(/(\.{3}|…)$/, ''); // it writes "..." when it thinks the speaker was cut off, so nearly always on stop
  return text.replace(/\S+/g, (word, at: number) => {
    const match = word.match(SENTENCE_END);
    if (!match) return word;
    const [, body, closing] = match;
    if (/[.@]|:\/\//.test(body)) return word; // initials (এ.কে.), web and email addresses
    const last = at + word.length === text.length;
    if (!last && ABBREVIATIONS.has(body.replace(/^[^\p{L}]+/u, ''))) return word;
    return `${body}।${closing}`;
  });
}
