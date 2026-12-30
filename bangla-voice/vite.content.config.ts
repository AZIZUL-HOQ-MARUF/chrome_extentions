import { defineConfig } from 'vite';

// Injected scripts can't use import, so this one is built on its own as a single plain file.
export default defineConfig({
  publicDir: false,
  build: {
    target: 'chrome120',
    emptyOutDir: false,
    lib: { entry: 'src/content.ts', formats: ['iife'], name: 'banglaVoiceContent', fileName: () => 'content.js' },
  },
});
