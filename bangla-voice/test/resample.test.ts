import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Resampler } from '../src/resample.ts';

for (const rate of [16000, 44100, 48000]) {
  test(`${rate} Hz becomes a clean 16 kHz tone across block edges`, () => {
    const r = new Resampler(rate);
    const out: number[] = [];
    for (let start = 0; start + 128 <= rate; start += 128) {
      out.push(...r.push(Float32Array.from({ length: 128 }, (_, i) => Math.sin((2 * Math.PI * 440 * (start + i)) / rate))));
    }
    assert.ok(Math.abs(out.length - 16000) < 60, `got ${out.length} samples`);
    // a dropped or repeated sample at a block edge would show up as an error against the ideal tone
    const worst = Math.max(...out.slice(10).map((v, i) => Math.abs(v - Math.sin((2 * Math.PI * 440 * (i + 10)) / 16000))));
    assert.ok(worst < 0.03, `worst error ${worst}`);
  });
}
