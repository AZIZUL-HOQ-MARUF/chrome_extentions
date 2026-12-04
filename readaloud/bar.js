// Injected on demand into every frame of the page: (1) reads the text to speak and remembers where every word sits in the DOM,
// (2) highlights the word being spoken, (3) shows the draggable floating player (top frame only). The player lives in
// a shadow root so page CSS can't touch it.
(() => {
  if (window.__readaloudBar) return;
  window.__readaloudBar = true;

  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  let speed = 1;
  let state = 'idle';
  let hideTimer;
  const isTop = window === window.top;
  let tokens = []; // {text, sep, sn, so, en, eo}: one spoken word and its DOM position

  // ---------- text capture + word map ----------
  const hl = new Highlight();
  const sheet = new CSSStyleSheet(); // constructed sheet: not blocked by a page's CSP
  sheet.replaceSync('::highlight(readaloud){background-color:#fde047;color:#111827}');

  const cache = (fn) => { const m = new Map(); return (k) => (m.has(k) ? m.get(k) : (m.set(k, fn(k)), m.get(k))); };

  // mode: 'selection' | 'toEnd' (selection/caret start → end of article) | 'none'. Returns the words; changes nothing on the page.
  function scan(mode) {
    // cached per scan only: sections get opened and closed between scans
    const visible = cache((el) => !el.closest('script,style,noscript,template') && el.checkVisibility({ checkVisibilityCSS: true }));
    const block = cache((el) => { let x = el; while (x.parentElement && /^(inline|contents)/.test(getComputedStyle(x).display)) x = x.parentElement; return x; });
    const tokens = [];
    const sel = getSelection();
    if (mode === 'none' || !sel.rangeCount) return tokens;
    const range = sel.getRangeAt(0).cloneRange();
    if (mode === 'toEnd') {
      const at = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      const root = at?.closest('article,main,[role=main]') || document.body;
      range.collapse(true);
      if (range.startContainer.nodeType === 3) { // clicked mid-word: start at the beginning of that word
        const d = range.startContainer.data;
        let o = range.startOffset;
        while (o > 0 && /\S/.test(d[o - 1])) o--;
        range.setStart(range.startContainer, o);
      }
      range.setEnd(root, root.childNodes.length);
    } else if (range.collapsed) return tokens;

    const top = range.commonAncestorContainer;
    const walker = document.createTreeWalker(top.nodeType === 3 ? top.parentNode : top, NodeFilter.SHOW_TEXT);
    let prev = null, prevNode = null, prevBlock = null, tail = false;
    for (let n; (n = walker.nextNode()); ) {
      if (range.comparePoint(n, 0) > 0) break; // past the end
      if (range.comparePoint(n, n.length) < 0) continue; // before the start
      if (!n.parentElement || !visible(n.parentElement)) continue;
      const s = n === range.startContainer ? range.startOffset : 0;
      const e = n === range.endContainer ? range.endOffset : n.length;
      const blk = block(n.parentElement);
      let first = true;
      for (const m of n.data.slice(s, e).matchAll(/\S+/g)) {
        const so = s + m.index, eo = so + m[0].length;
        // a word split by inline tags (e.g. foo<b>bar</b>) stays one word
        if (first && m.index === 0 && prev && prevNode !== n && blk === prevBlock && tail) {
          prev.text += m[0]; prev.en = n; prev.eo = eo;
        } else {
          tokens.push((prev = { text: m[0], sep: first && prev && blk !== prevBlock ? '\n' : ' ', sn: n, so, en: n, eo }));
        }
        first = false;
        prevNode = n; prevBlock = blk;
        tail = eo === e;
      }
      if (first) tail = false; // whitespace-only node separates words
    }
    return tokens;
  }

  const toText = (words) => words.map((t, i) => (i ? t.sep : '') + t.text).join('');

  // The same words grouped under their headings (accordion cards count), for key points: [{title, text}]
  function sections(mode) {
    const words = scan(mode);
    const out = [{ title: [], text: [] }];
    let prev = null;
    for (const w of words) {
      const head = w.sn.parentElement.closest('h1,h2,h3,h4,h5,h6,[role=heading],summary,[aria-expanded]');
      if (head && head !== prev) out.push({ title: [], text: [] });
      out.at(-1)[head ? 'title' : 'text'].push(w);
      prev = head;
    }
    const found = out
      .map((s) => (s.title.length > 25 ? { title: [], text: [...s.title, ...s.text] } : s)) // a whole card marked as expandable, not a heading
      .filter((s) => s.text.length) // collapsed or empty: nothing to summarize
      .map((s) => ({ title: toText(s.title).replace(/\s+/g, ' ').replace(/:$/, ''), text: toText(s.text) }));
    return found.length || !words.length ? found : [{ title: '', text: toText(words) }];
  }

  // Like scan, but also gets ready to highlight the words. Returns the text to speak.
  function capture(mode) {
    hl.clear();
    tokens = scan(mode);
    if (tokens.length) {
      document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((x) => x !== sheet), sheet];
      CSS.highlights.set('readaloud', hl);
      if (mode === 'selection') getSelection().removeAllRanges(); // so the word highlight is visible
    }
    return toText(tokens);
  }

  function showWord(i) {
    const t = tokens[i];
    if (!t) return;
    const r = new Range();
    r.setStart(t.sn, t.so); r.setEnd(t.en, t.eo);
    hl.clear(); hl.add(r);
    const b = r.getBoundingClientRect();
    if (b.top < 90 || b.bottom > innerHeight - 130) t.sn.parentElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  let ui = null;
  function buildUI() {
    // ---------- player UI ----------
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        .bar{position:relative;overflow:hidden;display:flex;align-items:center;gap:12px;padding:10px 12px 12px 16px;cursor:grab;touch-action:none;user-select:none;
          background:rgba(17,24,39,.92);backdrop-filter:blur(12px);color:#f9fafb;border:1px solid rgba(255,255,255,.1);border-radius:18px;
          box-shadow:0 12px 40px rgba(0,0,0,.4);font:500 13px system-ui,sans-serif;animation:in .25s ease-out}
        .bar.drag{cursor:grabbing}
        @keyframes in{from{transform:translateY(20px);opacity:0}}
        .eq{display:flex;align-items:center;gap:3px;height:24px}
        .eq i{width:4px;height:6px;border-radius:2px;background:#2dd4bf;transition:height .2s}
        .playing .eq i{animation:beat .9s ease-in-out infinite}
        .playing .eq i:nth-child(2){animation-delay:-.7s}.playing .eq i:nth-child(3){animation-delay:-.4s}
        .playing .eq i:nth-child(4){animation-delay:-.55s}.playing .eq i:nth-child(5){animation-delay:-.2s}
        .loading .eq i{animation:pulse 1.2s ease-in-out infinite}
        @keyframes beat{0%,100%{height:5px}50%{height:22px}}
        @keyframes pulse{0%,100%{opacity:.3}50%{opacity:1}}
        .error .eq i{background:#f87171}
        .txt{min-width:150px;max-width:260px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        button{all:unset;cursor:pointer;display:grid;place-items:center;min-width:32px;height:32px;border-radius:10px;color:#e5e7eb;box-sizing:border-box}
        button:hover{background:rgba(255,255,255,.12)} button:focus-visible{outline:2px solid #2dd4bf}
        #speed{padding:0 8px;font-weight:600}
        svg{width:18px;height:18px;fill:currentColor}
        .prog{position:absolute;left:0;bottom:0;height:3px;background:#2dd4bf;width:0;transition:width .3s}
      </style>
      <div class="bar loading" role="region" aria-label="Readaloud player (drag to move)">
        <div class="eq"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="txt" id="txt" aria-live="polite">Starting…</div>
        <button id="restart" title="Start over" aria-label="Start over"><svg viewBox="0 0 24 24"><path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"/></svg></button>
        <button id="toggle" title="Pause" aria-label="Pause"></button>
        <button id="speed" title="Change speed" aria-label="Change speed">1×</button>
        <button id="close" title="Stop and close" aria-label="Stop and close"><svg viewBox="0 0 24 24"><path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z"/></svg></button>
        <div class="prog" id="prog"></div>
      </div>`;
    const $ = (id) => root.getElementById(id);
    const bar = root.querySelector('.bar');
    const PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
    const PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
    const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});
  
    $('toggle').innerHTML = PAUSE;
    $('toggle').onclick = () => send({ cmd: state === 'paused' ? 'resume' : 'pause' });
    $('restart').onclick = () => send({ cmd: 'restart' });
    $('speed').onclick = () => {
      speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
      $('speed').textContent = speed + '×';
      send({ cmd: 'speed', speed });
    };
    $('close').onclick = close;
  
    // ---------- drag anywhere ----------
    let custom = false; // true once the user has moved it
    const place = (x, y) => {
      const r = bar.getBoundingClientRect();
      x = Math.min(Math.max(0, x), innerWidth - r.width);
      y = Math.min(Math.max(0, y), innerHeight - r.height);
      Object.assign(host.style, { left: x + 'px', top: y + 'px', bottom: 'auto', transform: 'none' });
      custom = true;
      return { x, y };
    };
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = bar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('drag');
      let pos;
      const move = (ev) => { pos = place(ev.clientX - dx, ev.clientY - dy); };
      const up = () => {
        bar.classList.remove('drag');
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        if (pos) chrome.storage.local.set({ barPos: pos });
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
    });
    const onResize = () => { if (custom) { const r = host.getBoundingClientRect(); place(r.left, r.top); } };
    addEventListener('resize', onResize);
  
    function close() {
      send({ cmd: 'stop' });
      clearTimeout(hideTimer);
      removeEventListener('resize', onResize);
      host.remove();
      ui = null;
    }
  
    function update(m) {
      state = m.state;
      clearTimeout(hideTimer);
      bar.className = 'bar ' + (state === 'paused' ? '' : state);
      $('toggle').innerHTML = state === 'paused' ? PLAY : PAUSE;
      $('toggle').title = $('toggle').ariaLabel = state === 'paused' ? 'Resume' : 'Pause';
      $('prog').style.width = m.total ? (m.played / m.total) * 100 + '%' : '0';
      $('txt').textContent =
        state === 'playing' ? `Reading ${Math.min(m.played + 1, m.total)} / ${m.total}` :
        state === 'paused' ? `Paused · ${m.played} / ${m.total}` :
        state === 'idle' ? (m.note || 'Stopped') : (m.note || 'Working…');
      $('txt').title = $('txt').textContent;
      if (state === 'idle') hideTimer = setTimeout(close, 1800);
      else if (state === 'error') hideTimer = setTimeout(close, 8000);
    }
  
  
    chrome.storage.local.get({ speed: 1, barPos: null }).then((s) => {
      speed = s.speed;
      $('speed').textContent = speed + '×';
      if (s.barPos) place(s.barPos.x, s.barPos.y);
    });
    document.documentElement.append(host);
    return { update };
  }

  function onMsg(m, _sender, reply) {
    if (m.type === 'capture') return void reply({ text: capture(m.mode) });
    if (m.type === 'sections') return void reply(sections(m.mode));
    if (m.type === 'word') return showWord(m.index);
    if (m.type !== 'state') return;
    if (m.state === 'idle' || m.state === 'error') hl.clear();
    if (!isTop || (!ui && m.state === 'idle')) return; // closed by the user: don't pop back up for the stop message
    (ui ||= buildUI()).update(m);
  }

  chrome.runtime.onMessage.addListener(onMsg);
})();
