// Injected into a page's frames when dictation starts. The background script calls it through executeScript.
import { capture, insert } from './insert.ts';
import { onKeydown, show } from './pill.ts';
import type { Pill } from './types.ts';

declare global {
  var banglaVoice: { capture: typeof capture; insert: typeof insert };
}

// Injected again on every start: only the first copy may listen
if (!globalThis.banglaVoice) {
  globalThis.banglaVoice = { capture, insert };
  chrome.runtime.onMessage.addListener((msg: { pill?: Pill | null }) => { if (msg.pill !== undefined) show(msg.pill); });
  addEventListener('keydown', onKeydown, true);
}
