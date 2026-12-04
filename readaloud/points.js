// Injected on demand into the top frame: the key points panel. Lives in a shadow root so page CSS can't touch it.
(() => {
  if (window.__readaloudPoints) return;
  window.__readaloudPoints = true;
  let ui = null;
  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});
  const line = (p) => (p.title ? p.title + ': ' : '') + p.text.replace(/\s+/g, ' ').trim();

  function build() {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;right:24px;top:24px;z-index:2147483647';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        .panel{box-sizing:border-box;width:min(380px,calc(100vw - 48px));max-height:calc(100vh - 140px);display:flex;flex-direction:column;gap:10px;padding:14px 16px;user-select:none;
          background:rgba(17,24,39,.96);color:#f9fafb;border:1px solid rgba(255,255,255,.1);border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.4);font:400 14px/1.5 system-ui,sans-serif}
        h2{margin:0;font-size:14px;font-weight:600}
        ul{margin:0;padding-left:18px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#4b5563 transparent} ul:focus-visible{outline:2px solid #2dd4bf} li{margin:0 0 8px} li::marker{color:#2dd4bf}
        p{margin:0} .tip{font-size:12px;color:#9ca3af}
        .row{display:flex;gap:8px}
        button{all:unset;cursor:pointer;padding:5px 12px;border-radius:10px;background:rgba(255,255,255,.12);font-weight:500;font-size:13px}
        button:hover{background:rgba(255,255,255,.22)} button:focus-visible{outline:2px solid #2dd4bf}
        [hidden]{display:none!important}
      </style>
      <div class="panel" role="region" aria-label="Readaloud key points">
        <h2>Key points</h2>
        <p id="note" role="status"></p>
        <ul id="list" tabindex="0" aria-label="Points"></ul>
        <p class="tip">Collapsed sections may be skipped, so open them first. AI can get details wrong: check the page.</p>
        <div class="row">
          <button id="download">Download model</button>
          <button id="read">Read aloud</button>
          <button id="copy">Copy</button>
          <button id="close">Close</button>
        </div>
      </div>`;
    const $ = (id) => root.getElementById(id);
    let points = [];
    let opts;

    function update(m) {
      points = m.points || [];
      opts = m.opts;
      $('note').textContent = {
        loading: 'Finding the key points… The first time can take up to a minute.',
        done: '',
        download: "Chrome's on-device AI model is not downloaded yet. It is a one-time download of a few GB, then it works offline.",
      }[m.state] ?? m.note;
      $('note').hidden = m.state === 'done';
      $('list').replaceChildren(...points.map((p) => {
        const li = document.createElement('li');
        if (p.title) li.append(Object.assign(document.createElement('b'), { textContent: p.title + ': ' }));
        li.append(line({ text: p.text }));
        return li;
      }));
      $('download').hidden = m.state !== 'download';
      $('list').hidden = !points.length;
      $('read').hidden = $('copy').hidden = !points.length || m.state === 'writing';
      $('copy').textContent = 'Copy';
    }

    $('download').onclick = async () => {
      $('download').hidden = true;
      $('note').textContent = 'Starting the download…';
      try {
        const model = await Summarizer.create({
          ...opts,
          monitor: (m) => m.addEventListener('downloadprogress', (e) => { $('note').textContent = `Downloading the model… ${Math.round(e.loaded * 100)}%`; }),
        });
        model.destroy();
        $('note').textContent = 'The model is ready. Choose key points from the right-click menu again.';
      } catch (e) {
        $('note').textContent = 'Could not download the model here: ' + (e.message || e);
        $('download').hidden = false;
      }
    };
    $('read').onclick = () => send({ cmd: 'speak', text: points.map(line).join('\n') });
    $('copy').onclick = async () => {
      try { await navigator.clipboard.writeText(points.map((p) => '- ' + line(p)).join('\n')); $('copy').textContent = 'Copied'; }
      catch { $('copy').textContent = 'Copy blocked by this page'; }
    };
    $('close').onclick = () => { send({ cmd: 'points-stop' }); host.remove(); ui = null; };
    document.documentElement.append(host);
    return { update };
  }

  chrome.runtime.onMessage.addListener((m) => {
    if (m.type !== 'points' || (!ui && m.state !== 'loading' && m.state !== 'error')) return; // closed by the user: stay closed
    (ui ||= build()).update(m);
  });
})();
