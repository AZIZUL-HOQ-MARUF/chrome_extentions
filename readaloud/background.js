const DEFAULTS = { voice: 'af_heart', speed: 1 };
const MENU_SEL = 'readaloud-selection';
const MENU_END = 'readaloud-to-end';
const MENU_POINTS_SEL = 'readaloud-points-selection';
const MENU_POINTS_END = 'readaloud-points-to-end';

let tabId = null; // tab showing the player bar
let last = { state: 'idle' };

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_SEL, title: 'Readaloud: read selection (Alt+Shift+V)', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU_END, title: 'Readaloud: read from here to end of article', contexts: ['page', 'selection'] });
    chrome.contextMenus.create({ id: MENU_POINTS_SEL, title: 'Readaloud: key points of selection', contexts: ['selection'] });
    chrome.contextMenus.create({ id: MENU_POINTS_END, title: 'Readaloud: key points from here to end of article', contexts: ['page'] });
  });
  // Download the voice model now, in the background, so the first read doesn't have to wait for it
  ensureOffscreen().then(() => toOffscreen({ cmd: 'preload' }));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_SEL) start('selection', tab?.id, info.selectionText);
  else if (info.menuItemId === MENU_END) start('toEnd', tab?.id);
  else if (info.menuItemId === MENU_POINTS_SEL) keyPoints('selection', tab.id, info.selectionText);
  else if (info.menuItemId === MENU_POINTS_END) keyPoints('toEnd', tab.id);
});

chrome.commands.onCommand.addListener(async (cmd) => {
  const mode = cmd === 'read-to-end' ? 'toEnd' : 'selection';
  if (last.state !== 'idle') {
    // already reading: a fresh selection means "read this instead", otherwise the key stops playback
    tabId = await activeTabId();
    if (mode === 'toEnd' || (await pickFrame(mode, tabId)) === undefined) return toOffscreen({ cmd: 'stop' });
  }
  start(mode);
});

// The text being read belongs to the page: stop when that tab reloads, navigates away, or closes.
chrome.tabs.onUpdated.addListener((id, change) => { if (id === tabId && change.status === 'loading') stopReading(); });
chrome.tabs.onRemoved.addListener((id) => { if (id === tabId) stopReading(); });
function stopReading() {
  tabId = null;
  if (last.state !== 'idle') toOffscreen({ cmd: 'stop' });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'state' || msg.type === 'word') { // from the offscreen player
    if (msg.type === 'state') last = msg;
    if (tabId) chrome.tabs.sendMessage(tabId, msg).catch(() => {});
    return;
  }
  if (msg.type === 'points') { chrome.tabs.sendMessage(msg.tab, msg, { frameId: 0 }).catch(() => {}); return; }
  if (msg.target) return; // addressed to the offscreen document
  if (msg.cmd === 'read-selection') start('selection').then((found) => reply({ found }));
  else if (msg.cmd === 'speak') { start('none', null, msg.text); reply({}); }
  else if (msg.cmd === 'points-stop') { toOffscreen({ ...msg, tab: sender.tab.id }); reply({}); }
  else if (msg.cmd === 'speed' || msg.cmd === 'voice') {
    chrome.storage.local.set(msg.cmd === 'speed' ? { speed: msg.speed } : { voice: msg.voice });
    toOffscreen(msg); reply({});
  } else { toOffscreen(msg); reply({}); } // pause | resume | stop | restart
  return true; // async reply
});

// mode: 'selection' | 'toEnd' | 'none'. `fallback` is used when the page can't give us text (e.g. selection inside an iframe).
async function start(mode, tab, fallback = '') {
  tabId = tab || (await activeTabId());
  const say = (state, note) => chrome.tabs.sendMessage(tabId, { type: 'state', state, played: 0, total: 0, note }).catch(() => {});
  try {
    let text = '';
    try {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['bar.js'] });
      await say('loading', 'Reading the page…');
      await chrome.tabs.sendMessage(tabId, { type: 'capture', mode: 'none' }); // every frame forgets its previous words
      const frameId = mode === 'none' ? undefined : await pickFrame(mode, tabId);
      if (frameId !== undefined) text = (await chrome.tabs.sendMessage(tabId, { type: 'capture', mode }, { frameId }))?.text || '';
    } catch (e) { console.warn('capture failed', e); /* restricted page: no player bar, no highlighting */ }
    // Page content may live in an iframe the player can't see: read it from there (no word highlighting)
    if (!text && !fallback && mode !== 'none') fallback = await textFromFrames(mode, tabId);
    text ||= fallback;
    if (!text) {
      await say('error', mode === 'toEnd' ? 'Nothing to read: click inside the text first, then try again.' : 'No text selected.');
      return false;
    }
    await ensureOffscreen();
    toOffscreen({ cmd: 'play', text, ...(await chrome.storage.local.get(DEFAULTS)) });
    return true;
  } catch (e) {
    console.error('start failed', e);
    await say('error', 'Error: ' + (e.message || e));
    return false;
  }
}

// Sends the text to the on-device summarizer; the panel (points.js) shows the result. Leaves any reading in progress alone.
async function keyPoints(mode, tab, fallback = '') {
  const show = (state, note) => chrome.tabs.sendMessage(tab, { type: 'points', state, note }, { frameId: 0 }).catch(() => {});
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab }, files: ['points.js'] });
    await show('loading');
    let sections = [];
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab, allFrames: true }, files: ['bar.js'] });
      const frameId = await pickFrame(mode, tab);
      if (frameId !== undefined) sections = (await chrome.tabs.sendMessage(tab, { type: 'sections', mode }, { frameId })) || [];
    } catch (e) { console.warn('capture failed', e); }
    if (!sections.length) {
      const text = fallback || (await textFromFrames(mode, tab));
      if (text) sections = [{ title: '', text }];
    }
    if (!sections.length) return show('error', 'Nothing to summarize: click inside the text first, then try again.');
    await ensureOffscreen();
    toOffscreen({ cmd: 'points', tab, sections });
  } catch (e) {
    console.error('key points failed', e);
    await show('error', 'Error: ' + (e.message || e));
  }
}

const activeTabId = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;

// Which frame (top page or an iframe) holds the selection, or for 'toEnd' the caret? Prefer the focused one.
async function pickFrame(mode, tabId) {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => { const s = getSelection(); return { n: s.rangeCount ? (s.isCollapsed ? 1 : 2) : 0, t: window.__readaloudTouched || 0, focus: document.hasFocus() }; },
    });
    const ok = res.filter((r) => r.result && r.result.n >= (mode === 'selection' ? 2 : 1));
    // the frame you last clicked/selected in wins (a keyboard shortcut can blur the page, so focus alone isn't reliable)
    ok.sort((a, b) => b.result.t - a.result.t || b.result.focus - a.result.focus);
    return ok[0]?.frameId;
  } catch { return undefined; }
}

// Runs in every frame; the frame holding the selection/caret answers.
async function textFromFrames(mode, tabId) {
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      args: [mode],
      func: (mode) => {
        const sel = getSelection();
        if (mode === 'selection') return String(sel);
        if (!sel.rangeCount) return '';
        const r = sel.getRangeAt(0).cloneRange();
        const at = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
        const root = at?.closest('article,main,[role=main]') || document.body;
        r.collapse(true);
        r.setEnd(root, root.childNodes.length);
        return r.toString();
      },
    });
    return res.map((r) => r.result).find((t) => t && t.trim()) || '';
  } catch { return ''; }
}

async function ensureOffscreen() {
  if ((await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length) return;
  // WORKERS too: AUDIO_PLAYBACK alone is closed after 30s of silence, which kills the first-run model download
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK', 'WORKERS'], justification: 'Run the speech model and play audio' });
}

const toOffscreen = (msg) => chrome.runtime.sendMessage({ ...msg, target: 'offscreen' }).catch(() => {});
