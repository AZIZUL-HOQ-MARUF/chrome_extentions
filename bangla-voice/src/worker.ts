// Runs TinyASR (WebAssembly). C API: include/tinyasr.h in the TinyASR repo.
import { punctuate } from './punctuate.ts';
import type { Build, FromWorker, Stats, ToWorker } from './types.ts';
import { replaceWords, type Words } from './words.ts';

interface Engine {
  memory: WebAssembly.Memory;
  tinyasr_alloc(bytes: number): number;
  tinyasr_dealloc(ptr: number, bytes: number): void;
  tinyasr_clock(): number;
  tinyasr_load(asr: number, asrLen: number, vad: number, vadLen: number, err: number, errLen: number): number;
  tinyasr_session_new(models: number, lang: number, clock: number, beam: number, lowCpu: number, err: number, errLen: number): number;
  tinyasr_session_set_context(session: number, title: number, description: number, caption: number, score: number): void;
  tinyasr_session_push(session: number, pcm: number, samples: number): number;
  tinyasr_session_finish(session: number): number;
  tinyasr_session_free(session: number): void;
}
type Word = { text: string };
type Event = { type: 'commit'; words: Word[] } | { type: 'partial'; open: Word[]; tail: Word[] } | { type: 'eou' };

const BEAM = 1; // greedy, as in the TinyASR demo
const BEAM_WITH_WORDS = 4; // slower, but greedy search pays no attention to the word list
const ERR_LEN = 512;

let x: Engine;
let models = 0;
let session = 0;
let final: string[] = [];
let partial = '';
let replacements: Words['replace'] = [];
const stats: Stats = { file: '', loadMs: 0, memoryMB: 0, audioSec: 0, busySec: 0 };

const send = (m: FromWorker) => postMessage(m);
const text = (words: Word[]) => words.map((w) => w.text);

// Views are made fresh each time: the buffer is replaced whenever WASM memory grows.
const bytes = () => new Uint8Array(x.memory.buffer);
const cString = (s: string) => new TextEncoder().encode(s + '\0');
function put(data: Uint8Array) {
  const ptr = x.tinyasr_alloc(data.length);
  bytes().set(data, ptr);
  return ptr;
}
function readString(ptr: number) {
  const mem = bytes();
  return new TextDecoder().decode(mem.subarray(ptr, mem.indexOf(0, ptr)));
}
/** Calls a constructor that returns a pointer, or 0 with the reason in `err`. */
function create(make: (err: number) => number) {
  const err = put(new Uint8Array(ERR_LEN));
  const ptr = make(err);
  const reason = readString(err);
  x.tinyasr_dealloc(err, ERR_LEN);
  if (!ptr) throw new Error(reason || 'TinyASR gave no reason');
  return ptr;
}

const file = async (name: string) => {
  const res = await fetch('/engine/' + name).catch(() => null); // rejects when an extension file doesn't exist
  if (!res?.ok) throw new Error(`engine/${name} is missing, rebuild the extension`);
  return res;
};
const gunzip = async (name: string) =>
  new Uint8Array(await new Response((await file(name)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

async function load(build: Build) {
  const t = performance.now();
  const [relaxed, asr, vad] = await Promise.all([
    build === 'auto' ? file('tinyasr-relaxed.wasm').then((r) => r.arrayBuffer()) : null,
    gunzip('bn.tzf.gz'),
    gunzip('silero_vad.onnx.gz'),
  ]);
  const useRelaxed = relaxed && WebAssembly.validate(relaxed);
  stats.file = useRelaxed ? 'tinyasr-relaxed.wasm' : 'tinyasr.wasm';
  const wasm = useRelaxed ? relaxed : await (await file('tinyasr.wasm')).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(wasm, { env: { now: () => performance.now() / 1000 } });
  x = instance.exports as unknown as Engine;

  const asrPtr = put(asr);
  const vadPtr = put(vad);
  models = create((err) => x.tinyasr_load(asrPtr, asr.length, vadPtr, vad.length, err, ERR_LEN));
  x.tinyasr_dealloc(asrPtr, asr.length); // the library keeps its own copy
  x.tinyasr_dealloc(vadPtr, vad.length);
  stats.loadMs = performance.now() - t;
}

/** Runs one recognition call (it returns a JSON array of events), times it, and reports any new text. */
function recognise(call: () => number) {
  const t = performance.now();
  const events: Event[] = JSON.parse(readString(call()));
  stats.busySec += (performance.now() - t) / 1000;
  for (const e of events) {
    if (e.type === 'commit') {
      final.push(...text(e.words));
      partial = '';
    } else if (e.type === 'partial') {
      partial = text([...e.open, ...e.tail]).join(' ');
    }
  }
  if (events.length) report();
}
const tidy = (s: string) => punctuate(replaceWords(s, replacements));
function report() {
  stats.memoryMB = x.memory.buffer.byteLength / 2 ** 20;
  send({ type: 'update', final: tidy(final.join(' ')), partial: tidy(partial), stats });
}

async function handle(m: ToWorker) {
  if (m.type === 'start') {
    if (!models) await load(m.build);
    const lang = put(cString('bn'));
    const { listen, replace } = m.words;
    const beam = listen.length ? BEAM_WITH_WORDS : BEAM;
    session = create((err) => x.tinyasr_session_new(models, lang, x.tinyasr_clock(), beam, 0, err, ERR_LEN));
    x.tinyasr_dealloc(lang, 3);
    if (listen.length) {
      const list = cString(listen.join(' - ')); // the dash stops it from pairing up neighbouring entries
      const ptr = put(list);
      x.tinyasr_session_set_context(session, ptr, 0, 0, 0); // as a "title", the kind it weighs most; 0: default strength
      x.tinyasr_dealloc(ptr, list.length);
    }
    replacements = replace;
    final = [];
    partial = '';
    stats.audioSec = stats.busySec = 0;
    report();
  } else if (m.type === 'audio') {
    const ptr = put(new Uint8Array(m.pcm.buffer));
    recognise(() => x.tinyasr_session_push(session, ptr, m.pcm.length));
    x.tinyasr_dealloc(ptr, m.pcm.byteLength);
    stats.audioSec += m.pcm.length / 16000;
  } else {
    recognise(() => x.tinyasr_session_finish(session));
    x.tinyasr_session_free(session);
    partial = '';
    report();
    send({ type: 'stopped' });
  }
}

// One message at a time, in order: audio that arrives while the model loads waits here, so no words are lost.
let queue = Promise.resolve();
onmessage = ({ data }: MessageEvent<ToWorker>) => {
  queue = queue.then(() => handle(data));
  // The queue stays rejected after a failure; the offscreen document then replaces this worker.
  queue.catch((e) => send({ type: 'error', message: String(e?.message ?? e) }));
};
