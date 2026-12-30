import assert from 'node:assert/strict';
import { test } from 'node:test';
import { punctuate } from '../src/punctuate.ts';

const cases: Record<string, [string, string][]> = {
  'Bangla sentences end with a danda': [
    ['আমি ভাত খাই.', 'আমি ভাত খাই।'],
    ['আমি যাই. তুমি এসো.', 'আমি যাই। তুমি এসো।'],
    ['সে বলল "আমি যাব." তারপর গেল.', 'সে বলল "আমি যাব।" তারপর গেল।'],
    ['সে বলল "আমি যাব".', 'সে বলল "আমি যাব"।'],
    ['এটা ভালো\nআমি যাই.\n\nঠিক', 'এটা ভালো\nআমি যাই।\n\nঠিক'],
  ],
  'marks added by TinyASR go away': [
    ['আমি যাই।.', 'আমি যাই।'],
    ['আমি যাই।...', 'আমি যাই।'],
    ['আমি যাই।. তুমি এসো।', 'আমি যাই। তুমি এসো।'],
    ['আমি যাই...', 'আমি যাই'],
    ['আমি যাই…', 'আমি যাই'],
  ],
  'left alone': [
    'আমি যাই।', 'তুমি কেমন আছো?', 'দারুণ!', 'আচ্ছা... তারপর', '',
    'দাম ৩.৫ টাকা', 'দাম 3.5 টাকা', '১. প্রথম', 'বয়স ২৫.', 'বয়স 25.',
    'I like it.', 'আমি office.', 'দেখুন www.example.com', 'দেখুন https://bn.wikipedia.org/wiki/বাংলা.', 'লিখুন a@b.com', 'প্রথমআলো.কম দেখো',
    'ড. ইউনূস', '(মো. রহিম)', 'এ.কে. আজাদ',
  ].map((s) => [s, s]),
  'an abbreviation can still end a sentence': [['সে একজন ড.', 'সে একজন ড।']],
};
for (const [name, pairs] of Object.entries(cases)) {
  test(name, () => { for (const [input, expected] of pairs) assert.equal(punctuate(input), expected); });
}
