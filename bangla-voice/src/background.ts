import type { Capture } from './insert.ts';
import type {} from './content.ts';
import type { Command, Pill, State } from './types.ts';
import { loadWords } from './words.ts';

/** Where the current dictation goes. Kept in storage.session because this script can be stopped at any time. */
interface Dictation {
  tabId: number;
  documentId?: string; // missing: copy to the clipboard instead
}

const MENU = 'dictate';
const openSetup = () => chrome.tabs.create({ url: 'setup.html' });

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU, title: 'Bangla Voice: start / stop dictation', contexts: ['editable'] });
  });
  if (reason === 'install') openSetup();
});
chrome.action.onClicked.addListener(openSetup);

/** Shows a short badge on the toolbar icon, with the details in its tooltip. */
function badge(text: string, title = 'Bangla Voice', color = '#b3261e') {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  chrome.action.setTitle({ title });
}

/** Updates the pill in the page (null hides it). Pages that can't show one still have the badge. */
async function tell(tabId: number, pill: Pill | null) {
  const send = () => chrome.tabs.sendMessage(tabId, { pill });
  try {
    await send().catch(async (e) => {
      if (!pill) throw e;
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }); // the page was reloaded meanwhile
      await send();
    });
  } catch { /* closed tab or restricted page */ }
}
function tellError(tabId: number, label: string) {
  badge('!', label);
  return tell(tabId, { kind: 'error', label });
}

let creating: Promise<void> | undefined;
async function ensureOffscreen() {
  if ((await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA', 'CLIPBOARD'],
      justification: 'Record speech, turn it into text on this computer, and copy it when it cannot be typed',
    })
    .finally(() => { creating = undefined; });
  await creating;
}
async function toOffscreen(msg: Command) {
  if (msg.cmd === 'start') msg = { ...msg, words: await loadWords() }; // the offscreen document can't read storage
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ ...msg, target: 'offscreen' });
}

/** Finds the focused text box in any frame of the tab. Returns a message for the user if there is none to use. */
async function findBox(tabId: number): Promise<Dictation | string> {
  let frames: chrome.scripting.InjectionResult<{ kind: Capture; focus: boolean }>[];
  try {
    const target = { tabId, allFrames: true };
    await chrome.scripting.executeScript({ target, files: ['content.js'] });
    frames = await chrome.scripting.executeScript({
      target,
      func: () => ({ kind: banglaVoice.capture(), focus: document.hasFocus() }),
    });
  } catch {
    return 'Chrome does not let extensions type on this page.';
  }
  const top = frames.find((f) => f.frameId === 0)?.result;
  if (top?.kind === 'copy') return { tabId };
  // An unfocused frame still reports its last box, so it only counts if the page as a whole has lost the focus
  const focusKnown = frames.some((f) => f.result?.focus);
  const found = frames.find((f) => f.result && f.result.kind !== 'none' && (f.result.focus || !focusKnown));
  if (!found) return 'Click in a text box first.';
  if (found.result!.kind === 'password') return 'Bangla Voice does not type into password boxes.';
  return found.result!.kind === 'box' ? { tabId, documentId: found.documentId } : { tabId };
}

async function toggle(tab?: chrome.tabs.Tab) {
  const { phase }: State = await toOffscreen({ cmd: 'status' });
  if (phase === 'starting' || phase === 'listening') return toOffscreen({ cmd: 'stop' });
  if (phase === 'finishing' || tab?.id === undefined) return;
  const box = await findBox(tab.id);
  if (typeof box === 'string') return tellError(tab.id, box);
  await chrome.storage.session.set({ dictation: box });
  await toOffscreen({ cmd: 'start', build: 'auto' });
}

// One at a time, so a quick second press sees that the first one started
let queue: Promise<unknown> = Promise.resolve();
const enqueue = (tab?: chrome.tabs.Tab) => {
  queue = queue.then(() => toggle(tab)).catch((e) => { if (tab?.id !== undefined) return tellError(tab.id, String(e.message ?? e)); });
};
chrome.commands.onCommand.addListener((_command, tab) => enqueue(tab));
chrome.contextMenus.onClicked.addListener((_info, tab) => enqueue(tab));

async function deliver({ tabId, documentId }: Dictation, { final, error, needsPermission, cancelled }: State) {
  if (needsPermission) openSetup();
  if (cancelled) {
    badge('');
    return tell(tabId, null);
  }
  if (!final) return tellError(tabId, error ?? 'No speech was heard.');
  let done = false;
  if (documentId) {
    done = await chrome.scripting
      .executeScript({ target: { tabId, documentIds: [documentId] }, func: (text) => banglaVoice.insert(text), args: [final] })
      .then(([r]) => r.result === true, () => false); // the page or tab is gone
  }
  if (done) {
    badge('');
    await (error ? tellError(tabId, error) : tell(tabId, null));
  } else if (await toOffscreen({ cmd: 'copy', text: final })) {
    const label = (documentId ? 'The text could not go in the box, so it was copied.' : 'Text copied.') + ' Press Ctrl+V to paste it.';
    badge('COPY', label, '#1a5fb4');
    await tell(tabId, { kind: 'note', label });
  } else return tellError(tabId, 'The text could not be typed or copied. Click the Bangla Voice icon to see it.');
  await toOffscreen({ cmd: 'forget' });
}

async function onState(state: State) {
  const { dictation } = await chrome.storage.session.get<{ dictation?: Dictation }>('dictation');
  if (!dictation) return; // a test on the setup page, which shows its own state
  const { tabId, documentId } = dictation;
  const text = [state.final, state.partial].filter(Boolean).join(' ');
  if (state.phase === 'listening') {
    const label = state.error ?? (documentId ? 'Listening' : 'Listening. The text will be copied.');
    badge(state.error ? '!' : 'REC', label);
    await tell(tabId, { kind: 'rec', label, text });
  } else if (state.phase !== 'idle') {
    const label = state.phase === 'starting' ? 'Starting…' : 'Working out the last words…';
    badge('…', label);
    await tell(tabId, { kind: 'busy', label, text });
  } else {
    await chrome.storage.session.remove('dictation');
    await deliver(dictation, state);
  }
}
let states: Promise<unknown> = Promise.resolve(); // in order, so a late "listening" can't bring the pill back

// `state` comes from the offscreen document. Commands come from the setup page and are passed on.
chrome.runtime.onMessage.addListener((msg: { state?: State; target?: string } & Partial<Command>, _sender, reply) => {
  if (msg.state) {
    const { state } = msg;
    states = states.then(() => onState(state)).catch(console.error);
    return;
  }
  if (!msg.cmd || msg.target) return;
  toOffscreen(msg as Command).then(reply, (e) => reply({ error: String(e.message ?? e) }));
  return true; // async reply
});
