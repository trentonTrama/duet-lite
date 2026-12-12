import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The app always calls `/api` on its own address; in development Vite passes those calls on: to the
// mock, or to the real backend when DUET_API_URL names it (`npm run dev:desktop`). Live events come
// from their own port when mocking, so that rule goes first.
const backend = process.env.DUET_API_URL;
if (backend && !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend)) {
  throw new Error(`DUET_API_URL must be like http://127.0.0.1:4320, not "${backend}".`);
}
const proxy = {
  '/api/events': { target: backend ?? 'http://127.0.0.1:4011', changeOrigin: true },
  '/api': { target: backend ?? 'http://127.0.0.1:4010', changeOrigin: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Only this machine may reach it, like the backend.
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
});
