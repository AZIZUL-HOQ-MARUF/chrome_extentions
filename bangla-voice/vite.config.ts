import { defineConfig } from 'vite';

export default defineConfig({
  worker: { format: 'es' },
  build: {
    target: 'chrome120',
    modulePreload: false,
    rollupOptions: {
      input: { setup: 'setup.html', offscreen: 'offscreen.html', background: 'src/background.ts' },
      output: { entryFileNames: '[name].js' }, // the manifest needs background.js by name
    },
  },
});
