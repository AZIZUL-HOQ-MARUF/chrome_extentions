// The small status pill at the top of the page, and Esc to cancel while dictating.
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
.hint { color: #c4c7c5; font-size: 12px; }
.text { grid-column: 1 / -1; font-size: 17px; overflow-wrap: anywhere; }
.text:empty, .hint:empty { display: none; }
@keyframes pulse { to { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .rec .dot { animation: none; } }`;
const WORDS = 16; // the pill shows only the latest words

let host: HTMLElement | undefined;
let parts: Record<'pill' | 'label' | 'hint' | 'text', HTMLElement>;
let hideTimer: ReturnType<typeof setTimeout>;
let dictating = false;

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
  parts = { pill, label: add(pill, 'label'), hint: add(pill, 'hint'), text: add(pill, 'text') };
  parts.label.role = 'status'; // read aloud by screen readers; the changing words are not
  parts.text.lang = 'bn';
}

function hide() {
  host?.remove();
}

/** Every frame hears about the dictation, for Esc. Only the top one draws the pill. */
export function show(pill: Pill | null) {
  dictating = pill?.kind === 'rec' || pill?.kind === 'busy';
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
  parts.hint.textContent = dictating ? 'Esc to cancel' : '';
  parts.text.textContent = (words.length > WORDS ? '… ' : '') + words.slice(-WORDS).join(' ');
  if (!dictating) hideTimer = setTimeout(hide, 6000);
}

/** On window and in the capture phase, so the page doesn't also close its dialog or chat. */
export function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !dictating || e.isComposing) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  show(null);
  chrome.runtime.sendMessage({ cmd: 'cancel' });
}
