import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The app always calls `/api` on its own address; in development Vite passes those calls on.
// Live events come from their own port when mocking, so that rule goes first.
const proxy = {
  '/api/events': { target: 'http://127.0.0.1:4011', changeOrigin: true },
  '/api': { target: 'http://127.0.0.1:4010', changeOrigin: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Only this machine may reach it, like the backend.
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
});
