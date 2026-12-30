// Runs on the audio thread: turns the microphone into 40 ms pieces of 16 kHz mono audio.
import { Resampler } from './resample.ts';

// AudioWorklet globals, missing from TypeScript's DOM types
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const PIECE = 640;

class MicProcessor extends AudioWorkletProcessor {
  private resampler = new Resampler(sampleRate);
  private samples: number[] = [];

  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    this.samples.push(...this.resampler.push(channel));
    if (this.samples.length >= PIECE) {
      const pcm = Float32Array.from(this.samples);
      this.samples = [];
      this.port.postMessage(pcm, [pcm.buffer]);
    }
    return true;
  }
}

registerProcessor('mic', MicProcessor);
