import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { FeatureErrorBoundary } from './components/FeatureErrorBoundary.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { clearPrivateApiCaches } from './utils/cacheCleanup.ts';

// Immediately purge any legacy private API caches (e.g. api-sync-cache) on startup
void clearPrivateApiCaches();

// Register Workbox service worker in production builds when not embedded and not already registered by index.html
const isEmbeddedFrame = (() => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
})();
const alreadyRegisteredByShell =
  typeof window !== 'undefined' && Boolean((window as unknown as { __PWA_SW_REGISTERED__?: boolean }).__PWA_SW_REGISTERED__);

if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  !isEmbeddedFrame &&
  !alreadyRegisteredByShell
) {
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
    <FeatureErrorBoundary featureName="Application">
      <App />
    </FeatureErrorBoundary>
  </StrictMode>,
);
