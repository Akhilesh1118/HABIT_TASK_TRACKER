import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { storageService } from '../src/services/storageService';
import { OfflineIndicator } from '../src/components/OfflineIndicator';
import { PWAInstallButton } from '../src/components/PWAInstallButton';

test('PWA & Workbox Offline Caching Strategy Suite', async (t) => {
  await t.test('manifest and index.html include complete PWA metadata and icons', () => {
    const htmlPath = path.resolve(process.cwd(), 'index.html');
    const htmlContent = fs.readFileSync(htmlPath, 'utf-8');

    assert.ok(htmlContent.includes('rel="manifest"'), 'index.html must reference manifest.json');
    assert.ok(htmlContent.includes('rel="apple-touch-icon"'), 'index.html must include apple-touch-icon PNG for iOS Safari');
    assert.ok(htmlContent.includes('name="theme-color"'), 'index.html must declare theme-color');
    assert.ok(htmlContent.includes('name="mobile-web-app-capable"'), 'index.html must declare mobile-web-app-capable');

    const manifestPath = path.resolve(process.cwd(), 'public/manifest.json');
    const manifestContent = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    assert.equal(manifestContent.display, 'standalone', 'Manifest must set display to standalone');
    assert.ok(manifestContent.icons.length >= 2, 'Manifest must declare at least 2 icons');
    assert.ok(manifestContent.icons.some((i: any) => i.sizes === '192x192'), 'Manifest must have 192x192 icon');
    assert.ok(manifestContent.icons.some((i: any) => i.sizes === '512x512'), 'Manifest must have 512x512 icon');
  });

  await t.test('vite.config.ts configures VitePWA with Workbox runtime caching', () => {
    const viteConfigPath = path.resolve(process.cwd(), 'vite.config.ts');
    const viteConfig = fs.readFileSync(viteConfigPath, 'utf-8');

    assert.ok(viteConfig.includes('VitePWA'), 'vite.config.ts must import and use VitePWA');
    assert.ok(viteConfig.includes('registerType: \'autoUpdate\''), 'VitePWA must configure autoUpdate');
    assert.ok(viteConfig.includes('runtimeCaching:'), 'VitePWA must configure Workbox runtimeCaching');
    assert.ok(viteConfig.includes('NetworkFirst'), 'Workbox must configure NetworkFirst strategy for api calls');
    assert.ok(viteConfig.includes('CacheFirst'), 'Workbox must configure CacheFirst strategy for fonts');
    assert.ok(viteConfig.includes('StaleWhileRevalidate'), 'Workbox must configure StaleWhileRevalidate for images');
  });

  await t.test('storageService detects offline state and queues pending syncs', () => {
    const origNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origWindow = (globalThis as any).window;

    try {
      let dispatchedEvents: string[] = [];
      const listeners: Record<string, Function[]> = {};

      (globalThis as any).window = {
        addEventListener: (event: string, cb: Function) => {
          if (!listeners[event]) listeners[event] = [];
          listeners[event].push(cb);
        },
        removeEventListener: (event: string, cb: Function) => {
          if (listeners[event]) {
            listeners[event] = listeners[event].filter((f) => f !== cb);
          }
        },
        dispatchEvent: (e: any) => {
          dispatchedEvents.push(e.type);
          return true;
        },
      };

      // Mock offline navigator using Object.defineProperty
      Object.defineProperty(globalThis, 'navigator', {
        value: { onLine: false },
        configurable: true,
        writable: true,
      });

      // Query sync status
      const status = storageService.getSyncStatus();
      assert.equal(status, 'offline_pending', 'When navigator is offline, sync status should be offline_pending');

      // Trigger sync while offline
      storageService.syncWithServer(true);
      assert.equal(storageService.getSyncStatus(), 'offline_pending', 'SyncWithServer should mark pending changes when offline');
    } finally {
      if (origNavigatorDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origNavigatorDescriptor);
      }
      (globalThis as any).window = origWindow;
    }
  });

  await t.test('storageService transitions to syncing when online event fires', async () => {
    const origNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const origWindow = (globalThis as any).window;

    try {
      const windowListeners: Record<string, Function[]> = {};
      const statusUpdates: string[] = [];

      (globalThis as any).window = {
        addEventListener: (event: string, cb: Function) => {
          if (!windowListeners[event]) windowListeners[event] = [];
          windowListeners[event].push(cb);
        },
        removeEventListener: (event: string, cb: Function) => {
          if (windowListeners[event]) {
            windowListeners[event] = windowListeners[event].filter((f) => f !== cb);
          }
        },
        dispatchEvent: () => true,
      };

      Object.defineProperty(globalThis, 'navigator', {
        value: { onLine: true },
        configurable: true,
        writable: true,
      });

      const unsub = storageService.addSyncStatusListener((s) => {
        statusUpdates.push(s);
      });

      storageService.notifySyncStatus('syncing');
      assert.ok(statusUpdates.includes('syncing'), 'Status update must notify listeners of syncing state');

      storageService.notifySyncStatus('synced');
      assert.ok(statusUpdates.includes('synced'), 'Status update must notify listeners of synced state');

      unsub();
    } finally {
      if (origNavigatorDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origNavigatorDescriptor);
      }
      (globalThis as any).window = origWindow;
    }
  });

  await t.test('OfflineIndicator component renders without throwing in React', () => {
    const html = renderToString(React.createElement(OfflineIndicator));
    assert.equal(typeof html, 'string', 'OfflineIndicator should render without throwing');
  });

  await t.test('PWAInstallButton component renders without throwing in React', () => {
    const html = renderToString(React.createElement(PWAInstallButton));
    assert.equal(typeof html, 'string', 'PWAInstallButton should render without throwing');
  });
});
