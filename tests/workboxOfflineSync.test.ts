import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

test('Workbox Service Worker & Offline Sync Suite', async (t) => {
  const swPath = path.join(process.cwd(), 'public', 'sw.js');
  const indexHtmlPath = path.join(process.cwd(), 'index.html');
  const manifestPath = path.join(process.cwd(), 'public', 'manifest.json');

  await t.test('1. public/sw.js exists and implements Workbox 7.3.0 caching strategies', () => {
    assert.ok(fs.existsSync(swPath), 'public/sw.js must exist');
    const swContent = fs.readFileSync(swPath, 'utf8');

    // Workbox CDN import & core lifecycle
    assert.ok(
      swContent.includes('workbox-sw.js'),
      'sw.js must load Workbox from CDN'
    );
    assert.ok(
      swContent.includes('workbox.core.skipWaiting') || swContent.includes('skipWaiting'),
      'sw.js must configure skipWaiting for instant activation'
    );
    assert.ok(
      swContent.includes('workbox.core.clientsClaim') || swContent.includes('clientsClaim'),
      'sw.js must claim clients immediately'
    );

    // App Shell navigation strategy
    assert.ok(
      swContent.includes('request.mode === \'navigate\''),
      'sw.js must register a navigation route for App Shell'
    );
    assert.ok(
      swContent.includes('/index.html'),
      'sw.js must fall back to /index.html when offline'
    );

    // Google Fonts & Static Asset caching
    assert.ok(
      swContent.includes('fonts.googleapis.com') && swContent.includes('fonts.gstatic.com'),
      'sw.js must cache Google Fonts with specialized strategies'
    );
    assert.ok(
      swContent.includes('StaleWhileRevalidate'),
      'sw.js must use StaleWhileRevalidate strategy for static resources'
    );

    // Workbox Background Sync for mutations
    assert.ok(
      swContent.includes('workbox.backgroundSync.Queue'),
      'sw.js must configure a Workbox Background Sync Queue for offline mutations'
    );
    assert.ok(
      swContent.includes('/api/sync') && swContent.includes('/api/tasks'),
      'sw.js must intercept mutation endpoints for background synchronization'
    );
  });

  await t.test('2. index.html registers /sw.js and includes PWA icons', () => {
    assert.ok(fs.existsSync(indexHtmlPath), 'index.html must exist');
    const html = fs.readFileSync(indexHtmlPath, 'utf8');

    assert.ok(
      html.includes('navigator.serviceWorker.register(\'/sw.js\''),
      'index.html must register /sw.js'
    );
    assert.ok(
      html.includes('rel="manifest"') && html.includes('/manifest.json'),
      'index.html must link to /manifest.json'
    );
    assert.ok(
      html.includes('rel="apple-touch-icon"'),
      'index.html must specify apple-touch-icon for iOS compliance'
    );
    // Must NOT unregister on dev or port 3000
    assert.ok(
      !html.includes('navigator.serviceWorker.getRegistrations().then(function(regs) {\n              for (var i = 0; i < regs.length; i++) {\n                regs[i].unregister();'),
      'index.html must not proactively unregister service worker'
    );
  });

  await t.test('3. public/manifest.json conforms to PWA installability requirements', () => {
    assert.ok(fs.existsSync(manifestPath), 'public/manifest.json must exist');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    assert.equal(manifest.display, 'standalone', 'Manifest display must be standalone');
    assert.equal(manifest.start_url, '/', 'start_url must be /');
    assert.equal(manifest.scope, '/', 'scope must be /');
    assert.ok(manifest.name && manifest.short_name, 'Manifest must have name and short_name');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'Manifest must have icons');

    const has192 = manifest.icons.some((i: any) => i.sizes === '192x192' || i.sizes === 'any');
    const has512 = manifest.icons.some((i: any) => i.sizes === '512x512' || i.sizes === 'any');
    assert.ok(has192 && has512, 'Manifest must include both 192x192 and 512x512 icons');
  });

  await t.test('4. offlineSyncService tracks offline pending changes and provides reconnect sync', async () => {
    // Dynamic import to verify module imports and methods cleanly
    const { offlineSyncService } = await import('../src/services/offlineSyncService.ts');

    assert.ok(offlineSyncService, 'offlineSyncService must be defined');
    assert.equal(typeof offlineSyncService.getStatus, 'function');
    assert.equal(typeof offlineSyncService.markPendingChanges, 'function');
    assert.equal(typeof offlineSyncService.clearPendingChanges, 'function');
    assert.equal(typeof offlineSyncService.triggerSync, 'function');

    offlineSyncService.clearPendingChanges();
    assert.equal(offlineSyncService.hasPendingChanges(), false, 'Should have no pending changes after clear');

    offlineSyncService.markPendingChanges();
    assert.equal(offlineSyncService.hasPendingChanges(), true, 'Should reflect pending changes');
    assert.ok(offlineSyncService.getPendingCount() >= 1, 'Pending count should be >= 1');

    offlineSyncService.clearPendingChanges();
    assert.equal(offlineSyncService.hasPendingChanges(), false);
  });
});
