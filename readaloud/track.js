// Tiny always-on script (every frame): remembers when you last clicked or selected something in this frame,
// so the extension can tell which frame to read when a keyboard shortcut steals the page's focus.
const touch = () => { window.__readaloudTouched = Date.now(); };
addEventListener('pointerdown', touch, true);
document.addEventListener('selectionchange', touch);
