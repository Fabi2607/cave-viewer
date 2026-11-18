import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';

export default defineConfig(({ command }) => ({
  publicDir: command === 'serve' ? 'public' : false,
  plugins: [
    {
      name: 'copy-pwa-assets',
      writeBundle() { fs.copyFileSync('public/icon.svg', 'dist/icon.svg'); },
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Cave Viewer',
        short_name: 'Cave Viewer',
        description: '3D viewer for Survex .3d and Therion .lox cave survey files',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        orientation: 'any',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
    assetsInlineLimit: 100000,
    cssCodeSplit: false,
    // three.js (~510 kB) + inlined walls worker (~110 kB, carries its own three subset)
    chunkSizeWarningLimit: 750,
  },
}));
