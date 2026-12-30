// The small status pill at the top of the page, with Done (Enter) and Cancel (Esc) while dictating.
import type { Pill } from './types.ts';

const CSS = `
:host { all: initial !important; position: fixed !important; inset: 12px 0 auto !important; margin: 0 auto !important;
  width: fit-content !important; max-width: min(560px, calc(100vw - 24px)) !important; pointer-events: none !important; }
.pill { display: grid; grid-template-columns: auto 1fr auto; gap: 2px 10px; align-items: center; padding: 10px 16px; border-radius: 20px;
  background: #1f1f1f; color: #fff; font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 0 0 1px #fff4, 0 4px 16px #0006; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: #9aa0a6; }
.rec .dot { background: #ff5449; animation: pulse 1.2s infinite alternate; }
.error .dot { background: #ffb4ab; }
.note .dot { background: #7cc4ff; }
.buttons { display: flex; gap: 8px; margin-left: 12px; }
button { display: flex; align-items: center; gap: 8px; padding: 6px 14px; border: 0; border-radius: 999px; background: #3c4043; color: #fff;
  font: inherit; font-weight: 600; cursor: pointer; pointer-events: auto; }
button:hover { filter: brightness(1.2); }
.done { background: #8fe0bd; color: #07302a; }
button small { font-weight: 400; font-size: 12px; opacity: 0.8; }
[hidden] { display: none; }
.text { grid-column: 1 / -1; font-size: 17px; overflow-wrap: anywhere; }
.text:empty { display: none; }
@keyframes pulse { to { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .rec .dot { animation: none; } }`;
const WORDS = 16; // the pill shows only the latest words

let host: HTMLElement | undefined;
let parts: Record<'pill' | 'label' | 'done' | 'cancel' | 'text', HTMLElement>;
let hideTimer: ReturnType<typeof setTimeout>;
let dictating = false;
let listening = false;

const command = (cmd: 'stop' | 'cancel') => chrome.runtime.sendMessage({ cmd });
function cancel() {
  show(null);
  command('cancel');
}

function build() {
  host = document.createElement('bangla-voice-pill');
  host.popover = 'manual'; // the browser's top layer: above every dialog, without taking the focus
  const root = host.attachShadow({ mode: 'closed' }); // the page can't read the words before they are typed
  const sheet = new CSSStyleSheet(); // unlike a <style> tag, not blocked by strict sites
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];
  const add = (parent: Node, className: string) => {
    const el = document.createElement('div');
    el.className = className;
    parent.appendChild(el);
    return el;
  };
  const pill = add(root, 'pill');
  add(pill, 'dot');
  const label = add(pill, 'label');
  const buttons = add(pill, 'buttons');
  const button = (name: string, key: string, className: string, onclick: () => void) => {
    const el = document.createElement('button');
    el.className = className;
    el.append(name, Object.assign(document.createElement('small'), { textContent: key }));
    el.onclick = onclick;
    el.onmousedown = (e) => e.preventDefault(); // the text box keeps the focus
    buttons.append(el);
    return el;
  };
  parts = { pill, label, done: button('✓ Done', 'Enter', 'done', () => command('stop')), cancel: button('Cancel', 'Esc', 'cancel', cancel), text: add(pill, 'text') };
  // Sites close menus and dialogs on a click outside them, so they shouldn't hear about clicks here
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) host.addEventListener(type, (e) => e.stopPropagation());
  parts.label.role = 'status'; // read aloud by screen readers; the changing words are not
  parts.text.lang = 'bn';
}

function hide() {
  host?.remove();
}

/** Every frame hears about the dictation, for the keys. Only the top one draws the pill. */
export function show(pill: Pill | null) {
  dictating = pill?.kind === 'rec' || pill?.kind === 'busy';
  listening = pill?.kind === 'rec';
  if (window !== top) return;
  clearTimeout(hideTimer);
  if (!pill) return hide();
  if (!host) build();
  if (!host!.isConnected) {
    document.documentElement.append(host!);
    host!.showPopover();
  }
  const words = (pill.text ?? '').split(' ');
  parts.pill.className = `pill ${pill.kind}`;
  if (parts.label.textContent !== pill.label) parts.label.textContent = pill.label;
  parts.done.hidden = !listening;
  parts.cancel.hidden = !dictating;
  parts.text.textContent = (words.length > WORDS ? '… ' : '') + words.slice(-WORDS).join(' ');
  if (!dictating) hideTimer = setTimeout(hide, 6000);
}

/** On window and in the capture phase, so the page doesn't also close its dialog or send the message. */
export function onKeydown(e: KeyboardEvent) {
  if (!dictating || e.isComposing || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
  if (e.key !== 'Escape' && e.key !== 'Enter') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key === 'Escape') cancel();
  else if (listening) command('stop'); // a second Enter while it finishes does nothing, rather than sending the message early
}
