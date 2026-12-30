// Remembers the text box you were in, and types text into it later.

interface Target {
  el: HTMLElement;
  text: string; // what the box held when dictation started
  start: number | null; // cursor in an input or textarea (null: this input type doesn't tell)
  end: number | null;
  range?: Range; // cursor in rich text; the browser keeps it in place as the page changes
  node?: Node; // where `range` began: if it has moved off this node, the page replaced the content
}

/** 'box': remembered. 'copy': there is a text box but it can't be typed into from here. */
export type Capture = 'box' | 'copy' | 'password' | 'none';

const TEXT_INPUTS = ['text', 'search', 'url', 'tel', 'email'];
let target: Target | undefined;

const isField = (el: Element): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
const isPassword = (el: Element) =>
  el instanceof HTMLInputElement && (el.type === 'password' || /password/i.test(el.autocomplete));
const canType = (el: HTMLElement) =>
  isField(el)
    ? !el.disabled && !el.readOnly && (el instanceof HTMLTextAreaElement || TEXT_INPUTS.includes(el.type))
    : el.isContentEditable;
const textOf = (el: HTMLElement) => (isField(el) ? el.value : el.textContent) ?? '';

/** The focused element, looking inside web components (closed ones too, where the extension API allows it). */
function focused() {
  let el = document.activeElement as HTMLElement | null;
  while (el) {
    const root: ShadowRoot | null = globalThis.chrome?.dom?.openOrClosedShadowRoot(el) ?? el.shadowRoot;
    if (!root?.activeElement) break;
    el = root.activeElement as HTMLElement;
  }
  return el;
}

function selectionIn(el: HTMLElement) {
  const root = el.getRootNode() as Document & { getSelection?(): Selection | null }; // Chrome has it on shadow roots too
  const selection = (root.getSelection?.() ?? document.getSelection())!;
  const range = selection.rangeCount ? selection.getRangeAt(0) : undefined;
  return { selection, range: range && el.contains(range.startContainer) ? range : undefined };
}

export function capture(): Capture {
  target = undefined;
  // Google Docs draws its own page and has no real text box
  if (location.hostname === 'docs.google.com' && location.pathname.startsWith('/document/')) return 'copy';
  const el = focused();
  if (!el) return 'none';
  if (el instanceof HTMLIFrameElement) return el.contentDocument ? 'none' : 'copy'; // another site's frame: out of reach
  if (isPassword(el)) return 'password';
  if (!canType(el)) return 'none';
  const range = isField(el) ? undefined : selectionIn(el).range?.cloneRange();
  target = {
    el,
    text: textOf(el),
    start: isField(el) ? el.selectionStart : null,
    end: isField(el) ? el.selectionEnd : null,
    range,
    node: range?.startContainer,
  };
  return 'box';
}

function restoreCursor({ el, text, start, end, range, node }: Target) {
  const wasFocused = focused() === el;
  const edited = textOf(el) !== text;
  if (!wasFocused) el.focus();
  if (isField(el)) {
    // After an edit the old position means nothing; the box's own cursor is the better guess
    if (!edited && start !== null) el.setSelectionRange(start, end);
    return;
  }
  const { selection, range: current } = selectionIn(el);
  const ownCursor = wasFocused && current; // focus() above puts the cursor at the start, which is no use
  if (edited && ownCursor) return;
  if (range && range.startContainer === node && el.contains(node)) {
    selection.removeAllRanges();
    selection.addRange(range);
  } else if (!ownCursor) {
    selection.selectAllChildren(el);
    selection.collapseToEnd();
  }
}

/** The characters on each side of the cursor (or selection). */
function neighbours(el: HTMLElement): [string, string] {
  if (isField(el)) return [el.value.charAt((el.selectionStart ?? 0) - 1), el.value.charAt(el.selectionEnd ?? Infinity)];
  const range = selectionIn(el).range;
  if (!range) return ['', ''];
  const { startContainer: start, startOffset, endContainer: end, endOffset } = range;
  // shortcut: at the edge of a text node it doesn't look past it, so no space is added right after a link
  return [
    start instanceof Text ? start.data.charAt(startOffset - 1) : (start.childNodes[startOffset - 1]?.textContent?.slice(-1) ?? ''),
    end instanceof Text ? end.data.charAt(endOffset) : '',
  ];
}

const pause = () => new Promise((r) => setTimeout(r, 50));
const squash = (s: string) => s.replace(/\s+/g, ' ');
const count = (el: HTMLElement, text: string) => squash(textOf(el)).split(squash(text)).length;

/** Types `text` at the remembered cursor. False if the box is gone or did not take all of it. */
export async function insert(text: string) {
  const t = target;
  target = undefined;
  if (!t?.el.isConnected || isPassword(t.el) || !canType(t.el)) return false;
  restoreCursor(t);
  await pause(); // rich editors learn about the new cursor from an event that arrives a moment later
  if (focused() !== t.el) return false;
  const before = count(t.el, text);
  const [left, right] = neighbours(t.el);
  const spaced = (/\S/.test(left) ? ' ' : '') + text + (/[\p{L}\p{N}]/u.test(right) ? ' ' : '');
  // Deprecated, but the only call that keeps undo and sends the events that React and rich editors listen for
  document.execCommand('insertText', false, spaced);
  await pause(); // some editors write the text themselves, a moment later
  return count(t.el, text) > before;
}
