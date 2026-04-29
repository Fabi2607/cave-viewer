import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  publicDir: command === 'serve' ? 'public' : false,
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
    assetsInlineLimit: 100000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 600,
  },
}));
