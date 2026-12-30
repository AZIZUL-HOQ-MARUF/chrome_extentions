# Chrome Extensions

Three Chrome extensions for everyday browsing.

---

## [Readaloud](./readaloud/)

Hear any web page read aloud in a natural voice. Select text and right-click, or press **Alt+Shift+V**. A floating player lets you pause, speed up, or start over.

- Offline — runs [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) entirely in the browser
- Private — your text never leaves your machine
- Word highlighting and auto-scroll while reading
- Key points of a page or selection, using Chrome's built-in Gemini Nano

**Setup:** `cd readaloud && npm install && npm run build`, then load unpacked in `chrome://extensions`.

---

## [Bangla Voice](./bangla-voice/)

Type Bangla by speaking. Click in any text box, press **Alt+Shift+D**, speak, and press it again: the text appears at your cursor.

- Offline — runs [TinyASR](https://github.com/dkaraush/tinyasr) entirely in the browser
- Private — your voice and text never leave your machine and are never saved
- Live text while you speak, and Esc to cancel

**Setup:** `cd bangla-voice && npm install && npm run build`, then load `bangla-voice/dist` unpacked in `chrome://extensions`.

---

## [Snipkit](./snipkit/)

Capture the current tab and annotate it instantly. One click opens a full editor — draw arrows, boxes, text, redact areas, then save or copy.

- Zero dependencies — pure HTML, CSS, and vanilla JS
- Keyboard shortcuts for every tool
- No build step needed

**Setup:** `node snipkit/generate-icons.js`, then load unpacked in `chrome://extensions`.
