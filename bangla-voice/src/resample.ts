/**
 * Streaming resampler to 16 kHz: linear interpolation over a 3-tap average.
 * Ported from the TinyASR demo (web/index.html, Apache 2.0), so the model hears what its authors tested with.
 */
export class Resampler {
  private step: number;
  private t = 0; // next output position, in input samples from the start of the block
  private lastRaw = 0;
  private lastSmooth = 0;

  constructor(inputRate: number) {
    this.step = inputRate / 16000;
  }

  push(block: Float32Array): number[] {
    const n = block.length;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const before = i > 0 ? block[i - 1] : this.lastRaw;
      const after = i + 1 < n ? block[i + 1] : block[i];
      x[i] = this.step >= 2 ? (before + block[i] + after) / 3 : block[i];
    }
    const out: number[] = [];
    let t = this.t;
    for (; t < n - 1; t += this.step) {
      const k = Math.floor(t);
      const a = k < 0 ? this.lastSmooth : x[k];
      out.push(a + (x[k + 1] - a) * (t - k));
    }
    this.t = t - n;
    this.lastRaw = block[n - 1];
    this.lastSmooth = x[n - 1];
    return out;
  }
}
