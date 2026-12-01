// Runs the model off the offscreen page's main thread: generating a sentence can take seconds on CPU,
// and the main thread must stay free for word highlighting, pause and speed changes.
import { loadTTS, synth } from './engine.js';

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') {
      await loadTTS((note) => self.postMessage({ type: 'status', note }));
      self.postMessage({ type: 'loaded', id: m.id });
    } else if (m.type === 'synth') {
      const { audio, sampling_rate } = await synth(m.text, m.voice, m.speed);
      const copy = new Float32Array(audio); // own buffer so it can be transferred
      self.postMessage({ type: 'audio', id: m.id, audio: copy, sampling_rate }, [copy.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: m.id, message: String(e.message || e) });
  }
};
