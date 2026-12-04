# Readaloud: natural read-aloud for any web page

Select text on any page and hear it in a natural, human-sounding voice. A floating player shows what is playing and lets you pause, speed up, start over or close it.

- **Offline.** The voice is [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX), a small neural text-to-speech model that runs inside your browser. No account, no API key, no AI service.
- **One-time download.** The first time you use it the model is downloaded and cached by the browser. After that it works with no internet.
- **Private.** Your text never leaves your machine. After the first download the extension makes no network requests.
- **Key points.** Get a short bullet summary of a page or selection, written on your machine by Chrome's built-in Gemini Nano model.

## Setup (first time)

You need [Node.js](https://nodejs.org) 18 or newer and Google Chrome.

```powershell
cd readaloud
npm install
npm run build
```

`npm run build` creates a `dist/` folder (the bundled speech engine plus WASM files, about 35 MB). It is not committed to git, so run this again after cloning.

Then load it into Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this `readaloud` folder.

### After you change code

- Changed `src/*`? Run `npm run build`, then click the reload arrow on the extension card.
- Changed `background.js`, `bar.js`, `points.js`, popup files or `manifest.json`? Just click the reload arrow. No rebuild needed.
- You never need to delete and reinstall the extension.

## Using it

**Read a selection**
1. Select text on any page.
2. Right-click, then choose **Readaloud: read selection**. Or press **Alt+Shift+V**. While reading, pressing it again with nothing selected stops playback; with a new selection it switches to that text.

**Read to the end of the article**
1. Click once in the text where you want to start (or select the first few words).
2. Right-click, then choose **Readaloud: read from here to end of article**. Or press **Alt+Shift+B**.
3. It reads on from that point to the end of the page's `<article>`/`<main>` area (or the whole page if it has none), skipping hidden text.

**Get the key points**
1. Open any collapsed sections you want included. Hidden text is skipped.
2. Select some text, or click once where you want to start.
3. Right-click, then choose **Readaloud: key points of selection** or **Readaloud: key points from here to end of article**.
4. A panel shows one point per section (headings and accordion cards), as they are written. Long sections get one point per 120 words or so, and very short ones are shown as they are. A long list scrolls inside the panel. **Read aloud** speaks them, **Copy** copies them, **Close** cancels.

This needs Chrome 138 or newer on a desktop, and either 16 GB of RAM with 4 CPU cores or a GPU with more than 4 GB of memory, plus 22 GB of free disk space. If the model (about 4 GB) is missing, the panel offers to download it. Check it at `chrome://on-device-internals`.

The first read downloads the voice model and the player shows the percentage. Later reads start in a second or two.

If a shortcut doesn't work, set your own at `chrome://extensions/shortcuts`. (Alt+Shift+R is Chrome's own Reading Mode, so it isn't used.)

**Word highlighting.** The word being spoken is highlighted in yellow on the page and the page scrolls to keep it in view. Timing is estimated from word length and punctuation and re-synced every sentence, so it can be a fraction of a second off. It also works inside iframes (many course sites embed their lessons that way), which is why the extension asks for access to all sites.

### The floating player

**Drag it anywhere** by its background (not the buttons). It remembers where you left it.


| Control | What it does |
|---|---|
| Moving bars | Animate while audio plays, flat when paused |
| Pause / play | Pause and resume at the exact spot |
| Start over | Restart the same text from the beginning |
| `1×` button | Cycles speed 0.75×, 1×, 1.25×, 1.5×, 1.75×, 2×. Applies within a sentence or two |
| ✕ | Stop and close the player |

The thin line along the bottom shows progress. The player closes itself shortly after the text finishes.

### Toolbar popup

Click the Readaloud icon to pick a **voice** (Heart is the most natural), set the **default speed**, read the current selection, or test a voice.

## How it works

```
right-click / Alt+Shift+V
        │
background.js ──inject──▶ bar.js          floating player (shadow DOM in the page)
        │  ▲                  │ buttons
        ▼  │ state            ▼
offscreen.html + src/offscreen.js          splits text into sentences, generates
        └── src/engine.js (Kokoro)         audio ahead of playback, plays gaplessly
```

- Text is split into paragraphs and sentences. Each is spoken with a short pause after it, and a longer one after paragraphs.
- Audio is generated two sentences ahead of what is playing, then scheduled with the Web Audio API so there are no gaps.
- The model runs in a **worker inside an offscreen document**, so playback continues while you switch tabs.
- With **WebGPU** (most recent Chrome on a normal GPU) the larger fp32 model is used, which is fast but a bigger first download (about 330 MB). Without WebGPU, a small 8-bit model (about 90 MB) runs on the CPU via WASM, which is slower.

## Known limits

- **Key points can be wrong.** It is a small model: use the bullets as a recap, not a replacement for the page. Sections are found from headings and expandable cards; on pages that mark up neither, the text is split by length instead.
- **Key points take time.** Expect roughly 5 to 8 seconds per section on integrated graphics, plus up to a minute to start the first time. Close cancels.
- **Speed depends on your machine.** If your computer generates speech slower than it plays, you will hear short gaps between sentences. WebGPU avoids this.
- **English voices only** in the picker. Kokoro has other languages but they are not wired up.
- Read-to-end follows the page's DOM order, so sidebars or comment sections inside the same `<main>` get read too.
- Cannot read from restricted pages such as `chrome://` or the Chrome Web Store (Chrome blocks extensions there).
- Speed changes apply to sentences not yet generated, so they take effect a sentence or two later.
- Selection text is read as plain text, so tables and code sound flat.

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Permissions, shortcut, security policy |
| `track.js` | Tiny always-on script that remembers which frame you last clicked in |
| `background.js` | Context menu, shortcut, routes messages, starts the offscreen player |
| `bar.js` | Runs in the page: reads text and maps words to the DOM, highlights the spoken word, draggable player UI |
| `points.js` | Runs in the page: the key points panel |
| `popup.html/css/js` | Toolbar popup |
| `offscreen.html`, `src/offscreen.js` | Chunking, generation queue, audio playback, word timing |
| `src/points.js` | Runs Chrome's Summarizer (Gemini Nano) in the offscreen document |
| `src/worker.js` | Runs the model in a worker thread so the page stays responsive while it generates |
| `src/engine.js` | Loads Kokoro (WebGPU or WASM) and generates speech |
| `build.mjs` | Bundles `src/` into `dist/` and copies the ONNX runtime WASM files |
| `generate-icons.js` | Regenerates `icons/` (`node generate-icons.js`) |

## Ideas for later

More languages, a "skip sentence" button, click a word to start reading from there.
