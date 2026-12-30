import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canListen, clean, replaceWords } from '../src/words.ts';

test('replaces whole words, keeping punctuation', () => {
  assert.equal(replaceWords('ঢাকা যাব। ঢাকার পথে, ঢাকা!', [['ঢাকা', 'সিলেট']]), 'সিলেট যাব। ঢাকার পথে, সিলেট!');
  assert.equal(replaceWords('কর কড়', [['ক', 'খ']]), 'কর কড়'); // not inside a word, nor before a vowel sign or nukta
});
test('prefers the longest match and never replaces twice', () => {
  assert.equal(replaceWords('ক খ গ', [['ক', 'গ'], ['ক খ', 'ঘ'], ['গ', 'ক']]), 'ঘ ক');
});
test('matches both ways of storing য়, and any letter case', () => {
  assert.equal(replaceWords('মে\u09AF\u09BC', [[clean('মে\u09DF'), 'ছেলে']]), 'ছেলে');
  assert.equal(replaceWords('Rahim rahim', [['rahim', 'রহিম']]), 'রহিম রহিম');
});
test('special characters are plain text', () => {
  assert.equal(replaceWords('c++ axb a.b', [['a.b', '$&'], ['c++', 'C']]), 'C axb $&');
});
test('knows which words the engine can listen for', () => {
  for (const w of ['রহিম', 'সিলেট', 'গাঁও', 'উৎসব', 'রহিম সাহেব', 'Kemon']) assert.equal(canListen(clean(w)), true, w);
  for (const w of ['চট্টগ্রাম', 'পাহাড়', 'মেয়ে', 'আম', '123', '', 'রহিম ভাই়']) assert.equal(canListen(clean(w)), false, w);
});
