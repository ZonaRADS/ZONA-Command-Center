import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { serviceWorkerPlugin } from './scripts/vite-sw-plugin';

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // When `wrangler dev` runs on 8787, API calls are proxied so cookies stay same-origin.
    proxy: { '/api': { target: 'http://localhost:8787', changeOrigin: false } },
  },
  // `vite preview` serves the static build only (no API proxy), which is how local-only mode is tested.
  preview: { port: 4173, proxy: {} },
  build: {
    target: 'es2022',
    sourcemap: false,
    cssMinify: true,
    chunkSizeWarningLimit: 300,
    // Never inline assets as data: URIs — the CSP only allows same-origin fonts and scripts.
    assetsInlineLimit: 0,
  },
});
