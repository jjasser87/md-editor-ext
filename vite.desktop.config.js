import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.js';
import { resolve } from 'node:path';

export default mergeConfig(base, defineConfig({
  root: resolve('src/desktop'),
  build: {
    outDir: resolve('desktop/renderer'),
    rollupOptions: { input: resolve('src/desktop/index.html') },
  },
}));
