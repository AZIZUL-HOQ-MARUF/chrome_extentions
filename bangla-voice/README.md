# Bangla Voice: offline Bangla voice typing

Click in a text box, press a shortcut, speak Bangla, and the text appears at your cursor.

- **Offline.** The [TinyASR](https://github.com/dkaraush/tinyasr) speech model runs inside your browser. No server, account or API key.
- **Private.** The extension makes no network requests. Audio and text are never saved.
- **No access to all sites.** It can only touch the tab you start it in.

## Setup

You need [Node.js](https://nodejs.org) 24 or newer and Google Chrome.

```powershell
cd bangla-voice
npm install
npm run build
```

The first build downloads the engine and model (about 39 MB) from one pinned TinyASR commit and checks each file's SHA-256. They are not committed to git.

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick `bangla-voice/dist`.
3. On the page that opens, allow the microphone. Choose **Allow while visiting the site**.

After a rebuild, click the reload arrow on the extension card and refresh your open pages.

## Using it

1. Click in a text box.
2. Press **Alt+Shift+D**, or right-click the box and choose **Bangla Voice**.
3. Speak. A pill at the top of the page shows the text as it is recognised.
4. Do the same again to stop. The text is typed at your cursor. **Esc** cancels instead.

To change the shortcut, or to test the microphone and speed, click the toolbar icon.

If the text can't be typed, it is copied and you are told to paste it. That happens in Google Docs, in frames from another site, and when the box is gone. It never types into password boxes.

### Punctuation

A "." that ends a Bangla sentence becomes "।". English, web addresses, common abbreviations (ড., মো.) and numbers are left alone, so a sentence ending in a number keeps its ".".

## Limits

- It makes mistakes. TinyASR reports word error rates of 14.4% (FLEURS) and 9.9% (Common Voice 17) for Bengali.
- Expect a short wait after you stop. On an Intel i7-1185G7 it was about 3 seconds for a 10-second dictation.
- Esc doesn't reach the extension from another tab or a frame from another site. Use the shortcut to stop.
- Chrome doesn't allow extensions on its own pages or the Web Store. There, only the toolbar icon shows messages.
- The model uses about 90 MB. It is unloaded after 5 idle minutes; the next start takes about half a second longer, and nothing you say meanwhile is lost.

## Permissions

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | Type into the page you start dictation in |
| `offscreen` | Record and run the model in the background |
| `storage` | Remember which tab the text goes to (never the text) |
| `clipboardWrite` | Copy the text when it can't be typed |
| `contextMenus` | The right-click menu item |

## Development

`npm test` runs the tests. The insertion and pill tests need Chrome installed. [CHECKLIST.md](CHECKLIST.md) lists what to try by hand.

| File | Job |
|---|---|
| `src/background.ts` | Shortcut, menu, and where the text goes |
| `src/offscreen.ts` | Microphone, clipboard, idle unload |
| `src/worker.ts` | Runs TinyASR |
| `src/insert.ts`, `src/pill.ts` | Text insertion, and the pill with Esc |
| `src/punctuate.ts` | "।" cleanup |

## Credits

- [TinyASR](https://github.com/dkaraush/tinyasr): engine and Bengali model, Apache License 2.0
- [Silero VAD](https://github.com/snakers4/silero-vad): speech detection, MIT License
- [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) by ESPnet: main training data of the model, CC BY 3.0

Full notices are in [THIRD-PARTY-LICENSES.txt](public/THIRD-PARTY-LICENSES.txt), which ships with the extension.
