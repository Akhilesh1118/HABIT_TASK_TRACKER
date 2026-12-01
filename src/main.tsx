import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { clearPrivateApiCaches } from './utils/cacheCleanup.ts';

// Immediately purge any legacy private API caches (e.g. api-sync-cache) on startup
void clearPrivateApiCaches();

// Register Workbox service worker in production builds for offline functionality and auto-updates
if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onNeedRefresh() {
      console.info('[PWA] New update ready. Refreshing to activate latest version.');
    },
    onOfflineReady() {
      console.info('[PWA] Workbox offline cache initialized. App ready for offline use.');
    },
    onRegistered(registration) {
      console.info('[PWA] Service Worker registered successfully:', registration?.scope);
    },
    onRegisterError(error) {
      console.warn('[PWA] Service Worker registration failed:', error);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
