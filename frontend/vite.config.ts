import { defineConfig, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';

const api = new URL(
  process.env.EVALS_API_URL || 'http://127.0.0.1:3100/api/v1',
);
const headers: Record<string, string> = JSON.parse(
  process.env.EVALS_EXTENSION_HEADERS || '{}',
);

// With EVALS_API_KEY this proxy lends its key to everyone who opens the page, so
// it only lets reads through. Without it, people use their own key in Settings.
// Never use a VITE_ variable for a key: Vite would write it into the public bundle.
const key = process.env.EVALS_API_KEY;
const readOnly = Boolean(key);
if (key) headers['x-api-key'] = key;

const proxy: Record<string, ProxyOptions> = {
  '/api/v1': {
    target: api.origin,
    changeOrigin: true,
    headers,
    rewrite: (path) =>
      api.pathname.replace(/\/+$/, '') + path.slice('/api/v1'.length),
    bypass: (req, res) => {
      if (!readOnly || req.method === 'GET') return undefined;
      res?.writeHead(405, { 'content-type': 'application/json', allow: 'GET' });
      res?.end(
        JSON.stringify({ message: 'This page is served in read-only mode.' }),
      );
      return false;
    },
    configure: (server) => {
      server.on('proxyRes', (answer) => {
        // The page hides its write actions when it sees this header.
        if (readOnly) answer.headers['x-evals-read-only'] = 'true';
      });
    },
  },
};

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, proxy },
  preview: { host: '127.0.0.1', port: 4173, proxy },
});
