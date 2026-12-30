import './my-words.ts';
import type { Build, Command, State } from './types.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const record = $<HTMLButtonElement>('record');
const build = $<HTMLSelectElement>('build');
const LABEL = { idle: 'Say a sentence in Bangla to try it.', starting: 'Starting…', listening: 'Listening. Speak Bangla.', finishing: 'Working out the last words…' };

let phase: State['phase'] = 'idle';
let allowed = false;
let mine = false; // recording started from this page, not by the shortcut

function status(text: string, error = false) {
  $('status').textContent = text;
  $('status').className = error ? 'error' : '';
}

function show(s: State) {
  phase = s.phase;
  if (phase === 'idle') mine = false;
  document.body.dataset.phase = phase;
  $('output').classList.toggle('has-text', !!(s.final || s.partial));
  const recording = phase === 'starting' || phase === 'listening';
  record.textContent = recording ? 'Stop recording' : 'Start recording';
  record.disabled = phase === 'finishing' || (!allowed && !recording);
  build.disabled = phase !== 'idle';
  if (allowed || s.error) status(s.error ?? LABEL[phase], !!s.error);
  $('final').textContent = s.final;
  $('partial').textContent = s.partial;
  $('finish').textContent = s.finishMs === undefined ? 'Not measured yet' : `${(s.finishMs / 1000).toFixed(1)} s`;
  if (!s.stats) return;
  const { file, loadMs, memoryMB, audioSec, busySec } = s.stats;
  $('file').textContent = file;
  $('load').textContent = `${(loadMs / 1000).toFixed(2)} s`;
  $('memory').textContent = `${Math.round(memoryMB)} MB`;
  if (busySec) $('speed').textContent = `${(audioSec / busySec).toFixed(1)} times as fast as you speak`;
}

async function send(c: Command) {
  const reply = await chrome.runtime.sendMessage(c);
  if (reply?.phase) show(reply);
  else if (reply?.error) status(reply.error, true);
}

chrome.runtime.onMessage.addListener((msg: { state?: State }) => { if (msg.state) show(msg.state); });

record.onclick = () => {
  mine = phase === 'idle';
  send(mine ? { cmd: 'start', build: build.value as Build } : { cmd: 'stop' });
};
// Don't leave the microphone on with no page showing it
addEventListener('pagehide', () => { if (mine) chrome.runtime.sendMessage({ cmd: 'stop' }); });

const permission = await navigator.permissions.query({ name: 'microphone' });
function showPermission() {
  allowed = permission.state === 'granted';
  const denied = permission.state === 'denied';
  $('allow-button').hidden = allowed || denied;
  record.hidden = !allowed;
  record.disabled = !allowed;
  if (allowed) status(LABEL[phase]);
  else if (denied) status('The microphone is blocked. Click the icon at the left of the address bar, allow the microphone, then reload this page.', true);
  else status('When Chrome asks, choose “Allow while visiting the site”. With “Allow this time” it will ask again later.');
}
permission.onchange = showPermission;
showPermission();
$('allow-button').onclick = async () => {
  try {
    (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
  } catch (e) {
    status(`Microphone: ${(e as Error).message}`, true);
  }
};
send({ cmd: 'status' });

// Chrome keeps some keys for itself and then leaves the shortcut unset without saying so
async function showShortcut() {
  const key = (await chrome.commands.getAll()).find((c) => c.name === 'dictate')?.shortcut;
  const keys = (key ?? '').split('+').filter(Boolean).map((k) => Object.assign(document.createElement('kbd'), { textContent: k }));
  $('shortcut').replaceChildren(
    ...(keys.length ? ['Press ', ...keys.flatMap((k) => [k, ' ']), 'or right-click the box and choose Bangla Voice.'] : ['Right-click the box and choose Bangla Voice. No shortcut is set yet.']),
  );
}
showShortcut();
addEventListener('focus', showShortcut); // back from Chrome's shortcut page
$('shortcut-button').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
