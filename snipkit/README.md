# Snipkit — Screenshot & Annotation Chrome Extension

A lightweight, zero-dependency Chrome extension for capturing browser tabs and annotating them instantly. One click captures the current tab and opens a full annotation editor in a new tab. Save or copy when done.

---

## Features

| Tool | Shortcut | Description |
|------|----------|-------------|
| Select | `S` | Click any annotation to select it. Drag to move, `Backspace` to delete |
| Text | `T` | Click anywhere on the image and type. `Enter` to confirm, `Shift+Enter` for newline |
| Circle | `C` | Drag to draw an ellipse |
| Rectangle | `R` | Drag to draw a rectangle outline |
| Arrow | `A` | Drag to draw a single-headed arrow |
| Double Arrow | `D` | Drag to draw a double-headed arrow |
| Black Box | `B` | Drag to redact / hide confidential content |
| Crop | `X` | Drag to select a region, then `Enter` or double-click to crop |

**Additional controls**

| Action | Shortcut |
|--------|----------|
| Undo | `Ctrl + Z` |
| Redo | `Ctrl + Y` |
| Save PNG | `Ctrl + S` |
| Copy to clipboard | `Ctrl + C` |
| Capture tab | `Alt + Shift + S` |
| Deselect / cancel | `Escape` |

---

## Installation

> The extension is not published on the Chrome Web Store. Load it manually in developer mode — takes about 30 seconds.

### Prerequisites
- Google Chrome (or any Chromium-based browser)
- Node.js (only needed once to generate the icons)

### Steps

**1. Clone the repository**

```bash
git clone https://github.com/your-username/snipkit.git
cd snipkit
```

**2. Generate the icons**

```bash
node generate-icons.js
```

This creates `icons/icon16.png`, `icon32.png`, `icon48.png`, and `icon128.png`. Pure Node.js — no npm install needed.

**3. Load the extension in Chrome**

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked**
4. Select the `snipkit/` folder

The Snipkit icon will appear in your Chrome toolbar.

---

## Usage

### Capturing a tab

- Click the **Snipkit icon** in the toolbar, or
- Press **`Alt + Shift + S`** from any page

The current visible tab is captured and the editor opens in a new tab.

### Annotating

1. Select a tool from the toolbar (or use its keyboard shortcut)
2. Set the **color** and **stroke width** using the controls in the toolbar
3. Draw directly on the screenshot
4. Use **Undo / Redo** to step through your changes

### Text tool

1. Select the Text tool (`T`)
2. Click anywhere on the image — a floating input box appears
3. Type your text (`Shift+Enter` for multiple lines)
4. Press `Enter` to place the text, or `Escape` to cancel

### Crop tool

1. Select the Crop tool (`X`)
2. Drag to draw a crop region — you'll see the dimensions and a dark overlay
3. Press `Enter` or double-click inside the selection to apply
4. Press `Escape` to cancel

### Moving and deleting annotations

- Switch to the **Select tool** (`S`)
- Hover over any annotation — the cursor changes to a move pointer
- **Click and drag** to reposition it
- **Click to select**, then press `Backspace` or `Delete` to remove it

### Saving

| Option | How |
|--------|-----|
| Download PNG | Click **Save** or press `Ctrl+S` — saves to your Downloads folder |
| Copy to clipboard | Click **Copy** or press `Ctrl+C` — paste directly into Slack, email, Jira, etc. |

---

## Project Structure

```
snipkit/
├── manifest.json        # Chrome extension manifest (MV3)
├── background.js        # Service worker: captures tab and opens editor
├── editor.html          # Editor tab layout
├── editor.css           # Dark-themed UI styles
├── editor.js            # All annotation logic (~650 lines, no dependencies)
├── generate-icons.js    # One-time icon generator (pure Node.js, no npm)
└── icons/
    ├── icon16.png
    ├── icon32.png
    ├── icon48.png
    └── icon128.png
```

**No build step. No npm. No frameworks.** Pure HTML, CSS, and vanilla JavaScript with the Canvas 2D API.

---

## Permissions

| Permission | Why it's needed |
|------------|-----------------|
| `activeTab` | Capture the visible area of the current tab |
| `storage` | Pass the screenshot from the background service worker to the editor tab |
| `tabs` | Open the editor in a new tab |

---

## Browser Support

Chrome 88+ (Manifest V3). Works in any Chromium-based browser that supports MV3 extensions (Edge, Brave, Arc, etc.).

---

## Contributing

1. Fork the repo
2. Load the unpacked extension from your fork
3. Make changes to `editor.js`, `editor.css`, or `editor.html`
4. Reload the extension in `chrome://extensions` after each change
5. Open a pull request

---

## License

MIT
