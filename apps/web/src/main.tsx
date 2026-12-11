import { client } from '@duet-lite/contract/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import './index.css';

// Same address as the page: Vite's proxy in development, the backend itself in production.
client.setConfig({ baseUrl: window.location.origin });

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
