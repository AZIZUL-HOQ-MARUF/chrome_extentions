// Owns the microphone and the recognition worker. Lives in an offscreen document because a service worker can't record.
import type { Build, Command, FromWorker, State, ToWorker } from './types.ts';
import type { Words } from './words.ts';
import workletUrl from './worklet.ts?worker&url';

interface Mic { stream: MediaStream; ctx: AudioContext }

let state: State = { phase: 'idle', final: '', partial: '' };
let worker: Worker | undefined;
let workerBuild: Build;
let mic: Mic | undefined;
let run = 0; // goes up on every start and stop, so a microphone that opens too late is closed again
let stoppedAt = 0;
let idleTimer: ReturnType<typeof setTimeout>;

/** Closes this document after 5 idle minutes. WASM memory never shrinks, so only ending the worker gives it back. */
function closeWhenIdle() {
  clearTimeout(idleTimer);
  if (state.phase === 'idle') idleTimer = setTimeout(() => close(), 5 * 60_000);
}
closeWhenIdle();

function set(change: Partial<State>) {
  state = { ...state, ...change };
  closeWhenIdle();
  chrome.runtime.sendMessage({ state }).catch(() => {}); // nobody listening is fine
}

function fail(error: string, needsPermission = false) {
  if (state.phase === 'idle') return; // a dying worker can report more than once
  run++;
  closeMic(mic);
  mic = undefined;
  worker?.terminate(); // its session may be half done
  worker = undefined;
  set({ phase: 'idle', partial: '', error, needsPermission });
}

const toWorker = (m: ToWorker, transfer: Transferable[] = []) => worker?.postMessage(m, transfer);

function startWorker(build: Build, words: Words) {
  if (worker && workerBuild !== build) {
    worker.terminate();
    worker = undefined;
  }
  if (!worker) {
    workerBuild = build;
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
      if (m.type === 'error') fail(`The speech engine stopped: ${m.message}.`);
      else if (m.type === 'stopped') set({ phase: 'idle', finishMs: performance.now() - stoppedAt });
      else set({ final: m.final, partial: m.partial, stats: m.stats });
    };
    worker.onerror = (e) => fail(`The speech engine could not start (${e.message || 'unknown reason'}).`);
  }
  toWorker({ type: 'start', build, words });
}

/** `raw` turns off the browser's sound processing: the model was trained on unprocessed audio. */
async function openMic(raw: boolean, onAudio: (pcm: Float32Array<ArrayBuffer>) => void): Promise<Mic> {
  const ctx = new AudioContext(); // the device's own rate; forcing 16 kHz here gives silence on some microphones
  try {
    await ctx.audioWorklet.addModule(workletUrl); // before the microphone opens, so its first sound is caught
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: raw ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : true,
    });
    const node = new AudioWorkletNode(ctx, 'mic');
    node.port.onmessage = (e) => onAudio(e.data);
    ctx.createMediaStreamSource(stream).connect(node);
    return { stream, ctx };
  } catch (e) {
    ctx.close();
    throw e;
  }
}

function closeMic(m?: Mic) {
  m?.stream.getTracks().forEach((t) => t.stop());
  m?.ctx.close();
}

async function record(raw: boolean, me: number) {
  let peak = 0;
  let heard = 0;
  const opened = await openMic(raw, (pcm) => {
    if (run !== me) return;
    if (peak < 0.001) {
      heard += pcm.length;
      for (const v of pcm) peak = Math.max(peak, Math.abs(v));
      if (peak >= 0.001) set({ error: undefined });
      else if (heard >= 32000 && raw) {
        // Some microphones give pure silence without the browser's processing: after 2 s of it, reopen with processing on
        closeMic(mic);
        mic = undefined;
        const next = ++run;
        return void record(false, next).catch((e) => run === next && fail(micError(e)));
      } else if (heard >= 32000 && !state.error) {
        set({ error: 'No sound from the microphone. Check that it is not muted and is the right input.' });
      }
    }
    toWorker({ type: 'audio', pcm }, [pcm.buffer]);
  });
  if (run !== me) return closeMic(opened);
  mic = opened;
  mic.stream.getTracks()[0].onended = () => run === me && stop(); // unplugged: keep what was said
  set({ phase: 'listening' });
}

const micError = (e: unknown) => {
  const { name, message } = e as Error;
  if (name === 'NotFoundError') return 'No microphone found. Plug one in and try again.';
  if (name === 'NotReadableError') return 'The microphone could not be opened. Another app may be using it.';
  if (name === 'NotAllowedError') return 'The microphone is blocked. Check Windows Settings > Privacy & security > Microphone.';
  return 'Microphone: ' + message;
};

async function start(build: Build, words: Words = { listen: [], replace: [] }) {
  if (state.phase !== 'idle') return;
  const me = ++run;
  set({ phase: 'starting', final: '', partial: '', finishMs: undefined, error: undefined, needsPermission: false, cancelled: false });
  try {
    // An offscreen document can't show Chrome's permission prompt, so the setup page has to
    const permission = await navigator.permissions.query({ name: 'microphone' });
    if (run !== me) return;
    if (permission.state !== 'granted') return fail('Microphone permission is needed. Allow it on the setup page.', true);
    startWorker(build, words);
    await record(true, me);
  } catch (e) {
    if (run === me) fail(micError(e));
  }
}

function stop() {
  if (state.phase !== 'starting' && state.phase !== 'listening') return;
  run++;
  closeMic(mic); // released before the last words are worked out
  mic = undefined;
  stoppedAt = performance.now();
  if (!worker) return set({ phase: 'idle' });
  set({ phase: 'finishing' });
  toWorker({ type: 'stop' });
}

/** Throws everything away. Ending the worker also drops audio it hasn't got to; the next start loads the model again. */
function cancel() {
  if (state.phase === 'idle') return;
  run++;
  closeMic(mic);
  mic = undefined;
  worker?.terminate();
  worker = undefined;
  set({ phase: 'idle', final: '', partial: '', error: undefined, cancelled: true });
}

/** The Clipboard API needs a focused page, which this one never is. */
function copy(text: string) {
  const box = document.createElement('textarea');
  box.value = text;
  document.body.append(box);
  box.select();
  const ok = document.execCommand('copy');
  box.remove();
  return ok;
}

chrome.runtime.onMessage.addListener((msg: Command & { target?: string }, _sender, reply) => {
  if (msg.target !== 'offscreen') return;
  if (msg.cmd === 'start') start(msg.build, msg.words);
  else if (msg.cmd === 'stop') stop();
  else if (msg.cmd === 'cancel') cancel();
  else if (msg.cmd === 'copy') reply(copy(msg.text));
  else if (msg.cmd === 'forget') set({ final: '' });
  else reply(state);
});
