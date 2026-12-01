import { KokoroTTS } from 'kokoro-js';
import { env } from '@huggingface/transformers';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';

// The model files are fetched once, then kept in the browser's Cache Storage (works offline afterwards).
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL('./', import.meta.url).href; // dist/ (same folder as this file)

let ttsPromise;
let notify = () => {};

/** Loads the model once. `onStatus(text)` gets human-readable progress (latest caller wins). Returns { tts, device }. */
export function loadTTS(onStatus) {
  if (onStatus) notify = onStatus;
  return (ttsPromise ??= (async () => {
    navigator.storage?.persist?.(); // ask Chrome not to evict the cached model when disk space runs low
    const progress = (p) => {
      if (p.status === 'progress' && p.file?.endsWith('.onnx')) notify(`Downloading voice model (one-time)… ${Math.round(p.progress)}%`);
    };
    notify('Loading voice model…');
    // WebGPU is much faster than WASM; fall back to the small quantized model on CPU.
    const gpu = await navigator.gpu?.requestAdapter().catch(() => null);
    if (gpu) {
      try {
        const tts = await KokoroTTS.from_pretrained(MODEL, { dtype: 'fp32', device: 'webgpu', progress_callback: progress });
        await tts.generate('Hello.', { voice: 'af_heart' }); // shader errors only show up when it actually runs
        return { tts, device: 'webgpu' };
      } catch (e) {
        console.warn('WebGPU load failed, using WASM', e);
      }
    }
    const tts = await KokoroTTS.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback: progress });
    return { tts, device: 'wasm' };
  })().catch((e) => { ttsPromise = undefined; throw e; }));
}

/** Returns { audio: Float32Array, sampling_rate } */
export async function synth(text, voice, speed) {
  const { tts } = await loadTTS();
  return tts.generate(text, { voice, speed });
}
