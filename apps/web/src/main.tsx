import { client } from '@duet-lite/contract/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { authFor, takeToken } from './lib/token.ts';
import './index.css';

// Before anything renders or routes: the token leaves the address bar first.
const token = takeToken();
// Same address as the page: Vite's proxy in development, the backend itself in production.
client.setConfig({ baseUrl: window.location.origin, auth: authFor(token) });

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
