// The "My words" part of the setup page.
import { canListen, clean, loadWords, type Words } from './words.ts';

const MAX_LISTEN = 32; // TinyASR keeps no more than this
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function row(text: string, remove: (w: Words) => void) {
  const li = document.createElement('li');
  li.append(Object.assign(document.createElement('span'), { textContent: text, lang: 'bn' }));
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Remove', className: 'link' });
  button.ariaLabel = `Remove ${text}`;
  button.onclick = () => change(remove);
  li.append(button);
  return li;
}

async function draw() {
  const { listen, replace } = await loadWords();
  $('listen-list').replaceChildren(...listen.map((word) => row(word, (w) => { w.listen = w.listen.filter((x) => x !== word); })));
  $('replace-list').replaceChildren(
    ...replace.map(([from, to]) => row(`${from} → ${to}`, (w) => { w.replace = w.replace.filter(([x]) => x !== from); })),
  );
}

async function change(edit: (w: Words) => void) {
  const words = await loadWords();
  edit(words);
  await chrome.storage.local.set({ words });
  await draw();
}

/** `add` returns the reason if the entry can't be added. */
function form(name: 'listen' | 'replace', add: (inputs: string[], words: Words) => string | undefined) {
  const el = $<HTMLFormElement>(`${name}-form`);
  const inputs = [...el.querySelectorAll('input')];
  el.onsubmit = async (e) => {
    e.preventDefault();
    let problem: string | undefined;
    await change((w) => { problem = add(inputs.map((i) => clean(i.value)), w); });
    $(`${name}-problem`).textContent = problem ?? '';
    if (!problem) el.reset();
    inputs[0].focus();
  };
}

form('listen', ([word], w) => {
  if (!word) return 'Type a word first.';
  if (!canListen(word)) {
    return `The engine can't listen for “${word}”. It skips words with joined letters (্), ড়, ঢ় or য়, and words under 3 characters. If it always types the same wrong word, add that under Always replace.`;
  }
  if (w.listen.includes(word)) return;
  if (w.listen.length >= MAX_LISTEN) return `The engine can listen for ${MAX_LISTEN} words. Remove one first.`;
  w.listen.push(word);
});
form('replace', ([from, to], w) => {
  if (!from || !to) return 'Fill in both boxes.';
  w.replace = [...w.replace.filter(([x]) => x !== from), [from, to]];
});
draw();
