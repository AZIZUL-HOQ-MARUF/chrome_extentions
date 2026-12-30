/** The user's own words, kept in chrome.storage.local. */
export interface Words {
  listen: string[]; // the engine is nudged towards these
  replace: [wrong: string, right: string][];
}

export const loadWords = async (): Promise<Words> =>
  (await chrome.storage.local.get<{ words?: Words }>('words')).words ?? { listen: [], replace: [] };

/** One spelling for letters like য়, which can be stored as one character or two. NFC gives the engine's own form. */
export const clean = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');

/** TinyASR silently skips words shorter than 3 characters, or with any character Rust doesn't call a letter: ্ and ় among them. */
export const canListen = (phrase: string) =>
  phrase.split(' ').every((word) => /^[\p{Alphabetic}\p{N}'’-]{3,32}$/u.test(word) && /\p{Alphabetic}/u.test(word));

/** Replaces whole words only, all in one pass, so one replacement is never replaced again. */
export function replaceWords(text: string, pairs: Words['replace']) {
  if (!pairs.length) return text;
  const right = new Map(pairs.map(([from, to]) => [from.toLowerCase(), to]));
  const longestFirst = [...right.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const wordChar = String.raw`[\p{L}\p{M}\p{N}]`;
  const pattern = new RegExp(`(?<!${wordChar})(?:${longestFirst.join('|')})(?!${wordChar})`, 'giu');
  return text.normalize('NFC').replace(pattern, (found) => right.get(found.toLowerCase()) ?? found);
}
