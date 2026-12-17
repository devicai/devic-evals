import { defineConfig, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

// The API key stays in this Node process. Never use a VITE_ variable for it:
// Vite would write the value into the public bundle.
const api = new URL(
  process.env.EVALS_API_URL || 'http://127.0.0.1:3100/api/v1',
);
const headers: Record<string, string> = JSON.parse(
  process.env.EVALS_EXTENSION_HEADERS || '{}',
);
if (process.env.EVALS_API_KEY) headers['x-api-key'] = process.env.EVALS_API_KEY;

const proxy: Record<string, ProxyOptions> = {
  '/api/v1': {
    target: api.origin,
    changeOrigin: true,
    headers,
    rewrite: (path) =>
      api.pathname.replace(/\/+$/, '') + path.slice('/api/v1'.length),
    // The browser only reads. Other methods must not borrow the API key.
    bypass: (req) => (req.method === 'GET' ? undefined : false),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, proxy },
  preview: { host: '127.0.0.1', port: 4173, proxy },
});
