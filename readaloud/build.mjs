// Bundles the speech engine and copies the ONNX runtime WASM files next to it.
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });

await build({
  entryPoints: { offscreen: 'src/offscreen.js', worker: 'src/worker.js' },
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  logLevel: 'info',
});

// transformers.js loads these at runtime from env.backends.onnx.wasm.wasmPaths (see src/engine.js)
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  cpSync(`node_modules/onnxruntime-web/dist/${f}`, `dist/${f}`);
}
console.log('Build done -> dist/');
