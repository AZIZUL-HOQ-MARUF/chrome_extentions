// Downloads TinyASR's engine and models at one pinned commit into public/engine/, checking each file's SHA-256.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const COMMIT = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const FILES = {
  'web/tinyasr-relaxed.wasm': '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d',
  'web/tinyasr.wasm': 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7',
  'models/bn.tzf.gz': 'acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791',
  'models/silero_vad.onnx.gz': '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
  'LICENSE': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
};
const dir = new URL('../public/engine/', import.meta.url);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

await mkdir(dir, { recursive: true });
await Promise.all(Object.entries(FILES).map(async ([path, hash]) => {
  const out = new URL(path.split('/').pop(), dir);
  const have = await readFile(out).catch(() => null);
  if (have && sha(have) === hash) return;
  console.log('Downloading', path);
  const res = await fetch(`https://raw.githubusercontent.com/dkaraush/tinyasr/${COMMIT}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== hash) throw new Error(`${path}: SHA-256 does not match the pinned file`);
  await writeFile(out, buf);
}));
