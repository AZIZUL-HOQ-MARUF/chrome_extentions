import type { Words } from './words.ts';

/** Which WASM build to run. 'auto': relaxed SIMD if this Chrome supports it, else the plain one. */
export type Build = 'auto' | 'plain';

export type Command = { cmd: 'start'; build: Build; words?: Words } | { cmd: 'stop' | 'cancel' | 'status' | 'forget' } | { cmd: 'copy'; text: string };

export interface Stats {
  file: string;
  loadMs: number;
  memoryMB: number;
  audioSec: number;
  busySec: number;
}

/** The offscreen document's whole state, broadcast on every change. */
export interface State {
  phase: 'idle' | 'starting' | 'listening' | 'finishing';
  final: string;
  partial: string;
  finishMs?: number;
  stats?: Stats;
  error?: string;
  needsPermission?: boolean;
  cancelled?: boolean;
}

/** What the pill shows. 'rec' and 'busy' stay up; 'note' and 'error' go away by themselves. */
export interface Pill {
  kind: 'rec' | 'busy' | 'note' | 'error';
  label: string;
  text?: string;
}

export type ToWorker =
  | { type: 'start'; build: Build; words: Words }
  | { type: 'audio'; pcm: Float32Array<ArrayBuffer> }
  | { type: 'stop' };

export type FromWorker =
  | { type: 'update'; final: string; partial: string; stats: Stats }
  | { type: 'stopped' }
  | { type: 'error'; message: string };
