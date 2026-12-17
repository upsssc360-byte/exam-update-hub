import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local integration: the dashboard SPA calls same-origin /api/* and /health;
// the dev server proxies them to the locally running Worker (wrangler dev).
// Browser-facing code keeps relative URLs — only the Vite server talks to the
// Worker loopback port.
const WORKER_ORIGIN = process.env.WORKER_ORIGIN ?? 'http://127.0.0.1:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      '/api': { target: WORKER_ORIGIN, changeOrigin: false },
      '/health': { target: WORKER_ORIGIN, changeOrigin: false },
    },
  },
});
