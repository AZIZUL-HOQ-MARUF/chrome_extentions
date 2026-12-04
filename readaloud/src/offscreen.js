// Runs the TTS model and plays audio. Lives in an offscreen document so playback survives page changes.
// The model lives in a worker (see worker.js); these two helpers talk to it.
import './points.js';

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const pending = new Map();
let nextId = 1;
let statusCb = () => {};
let loadPromise;

worker.onmessage = ({ data: m }) => {
  if (m.type === 'status') return statusCb(m.note);
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  if (m.type === 'error') p.reject(new Error(m.message)); else p.resolve(m);
};
worker.onerror = (e) => {
  for (const p of pending.values()) p.reject(new Error('Speech worker failed: ' + (e.message || 'could not start')));
  pending.clear();
};
const ask = (msg) => new Promise((resolve, reject) => { const id = nextId++; pending.set(id, { resolve, reject }); worker.postMessage({ ...msg, id }); });
const loadTTS = (onStatus) => {
  if (onStatus) statusCb = onStatus; // latest caller gets the progress text
  return (loadPromise ??= ask({ type: 'load' }).catch((e) => { loadPromise = undefined; throw e; }));
};
const synth = (text, voice, speed) => ask({ type: 'synth', text, voice, speed }); // -> { audio, sampling_rate }

const LOOKAHEAD = 2; // chunks generated ahead of playback; small so speed changes apply quickly
const GAP_SENTENCE = 0.18; // seconds of silence after a sentence
const GAP_PARAGRAPH = 0.55; // ...after a paragraph

let ctx;
let run = 0; // incremented on every play/stop so stale loops exit
let speed = 1;
let voice = 'af_heart';
let lastText = '';
let chunks = [];
let words = [];
let speedDirty = false; // speed changed while paused: applied on resume
let sources = [];
let timeline = []; // per scheduled chunk: when it plays and how far through it each word is (for highlighting)
let tick;
let lastWord = -1;
let played = 0;
let total = 0;
let state = 'idle';

const emit = (s, note = '') => {
  state = s;
  chrome.runtime.sendMessage({ type: 'state', state: s, played, total, note }).catch(() => {});
};

// Words are numbered by /\S+/g over the text; the page uses the same numbering to find them in the DOM.
// Each chunk is a run of sentences (max ~220 chars) and knows which words it covers.
function chunk(text) {
  const wordStarts = [...text.matchAll(/\S+/g)].map((m) => m.index);
  const out = [];
  let wi = 0, base = 0;
  for (const para of text.split('\n')) {
    let cur = null;
    const flush = (gap) => {
      if (!cur) return;
      const w0 = wi;
      while (wi < wordStarts.length && wordStarts[wi] < base + cur.end) wi++;
      const t = para.slice(cur.start, cur.end).replace(/\s+/g, ' ').trim();
      if (/[\p{L}\p{N}]/u.test(t)) out.push({ text: t, gap, w0, w1: wi }); // chunks with no letters are skipped
      cur = null;
    };
    // a sentence ends at . ! ? followed by whitespace, so "3.5" and "e.g." stay intact
    for (const m of para.matchAll(/.+?(?:[.!?]+["')\]]*(?=\s|$)|$)\s*/gs)) {
      if (cur && m.index + m[0].length - cur.start > 220) flush(GAP_SENTENCE);
      cur ??= { start: m.index, end: 0 };
      cur.end = m.index + m[0].length;
    }
    flush(GAP_PARAGRAPH);
    base += para.length + 1;
  }
  return out;
}

// How far through a chunk each word starts, estimated from word length and trailing punctuation.
function wordFractions(words) {
  const weights = words.map((w) => w.length + 1 + (/[,;:]$/.test(w) ? 2 : /[.!?]["')\]]*$/.test(w) ? 4 : 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  return weights.map((w) => (acc += w) / sum); // fraction at which word k ENDS
}

async function play(text) {
  stop();
  lastText = text;
  words = text.match(/\S+/g) || [];
  chunks = chunk(text);
  total = chunks.length;
  if (!total) return emit('idle');
  await begin(0);
}

// Generate and schedule audio starting at chunk `from` (0 = start; later = after a speed change).
async function begin(from) {
  halt();
  const me = ++run;
  played = from;
  lastWord = -1;
  speedDirty = false;
  ctx = new AudioContext();
  let nextTime = 0;
  tick = setInterval(onTick, 60);
  try {
    emit('loading', from ? 'Applying speed…' : 'Loading voice model…');
    await loadTTS((note) => run === me && emit('loading', note));
    if (run !== me) return;
    for (let i = from; i < chunks.length; i++) {
      // wait until playback catches up (keeps memory low)
      while (run === me && i - played >= LOOKAHEAD) await new Promise((r) => setTimeout(r, 150));
      if (run !== me) return;
      if (i === from) emit('loading', 'Preparing speech…');
      const c = chunks[i];
      const { audio, sampling_rate } = await synth(c.text, voice, speed);
      if (run !== me) return;
      const buf = ctx.createBuffer(1, audio.length, sampling_rate);
      buf.copyToChannel(audio, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const start = Math.max(ctx.currentTime + 0.05, nextTime);
      src.start(start);
      timeline.push({ start, dur: buf.duration, w0: c.w0, ends: wordFractions(words.slice(c.w0, c.w1)) });
      nextTime = start + buf.duration + c.gap;
      sources.push(src);
      src.onended = () => {
        if (run !== me) return;
        played++;
        if (played >= total) { emit('idle', 'Finished'); stop(); } else if (state === 'playing') emit('playing');
      };
      if (i === from) emit('playing');
    }
  } catch (e) {
    console.error(e);
    if (run === me) { emit('error', String(e.message || e)); stop(); }
  }
}

// Tells the page which word is being spoken (ctx.currentTime freezes while paused, so this pauses too).
function onTick() {
  if (!ctx || state !== 'playing') return;
  const t = ctx.currentTime;
  const c = timeline.findLast((x) => x.start <= t);
  if (!c || !c.ends.length) return;
  const frac = Math.min((t - c.start) / c.dur, 1);
  const k = c.ends.findIndex((end) => end >= frac);
  const word = c.w0 + (k < 0 ? c.ends.length - 1 : k);
  if (word !== lastWord) { lastWord = word; chrome.runtime.sendMessage({ type: 'word', index: word }).catch(() => {}); }
}

// Silently tear down audio and generation (no state message).
function halt() {
  run++;
  clearInterval(tick);
  timeline = [];
  sources.forEach((x) => { x.onended = null; try { x.stop(); } catch {} });
  sources = [];
  ctx?.close().catch(() => {});
  ctx = null;
}

function stop() {
  halt();
  if (state !== 'idle' && state !== 'error') emit('idle');
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'offscreen') return;
  if (msg.cmd === 'preload') loadTTS().catch((e) => console.warn('preload failed', e));
  else if (msg.cmd === 'play') { voice = msg.voice || voice; speed = msg.speed || speed; play(msg.text); }
  else if (msg.cmd === 'pause' && state === 'playing') { ctx?.suspend(); emit('paused'); }
  else if (msg.cmd === 'resume' && state === 'paused') { if (speedDirty) begin(played); else { ctx?.resume(); emit('playing'); } }
  else if (msg.cmd === 'stop') stop();
  else if (msg.cmd === 'restart' && lastText) play(lastText);
  else if (msg.cmd === 'speed') {
    if (msg.speed === speed) return;
    speed = msg.speed;
    // re-voice from the sentence being spoken so the change is heard right away
    if (state === 'playing') begin(played); else if (state === 'paused') speedDirty = true;
  }
  else if (msg.cmd === 'voice') voice = msg.voice;
});
