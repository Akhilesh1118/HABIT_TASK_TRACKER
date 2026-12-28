import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        // Use canonical public/manifest.json linked in index.html to avoid duplicate manifest tags;
        // globPatterns below already matches all public PNG/SVG icons without duplicate precache entries.
        manifest: false,
        workbox: {
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/announcements/,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-announcements-cache',
                networkTimeoutSeconds: 3,
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Never cache /api/sync or any authenticated/private API response in Service Worker CacheStorage.
              // Offline persistence is handled exclusively via user-scoped client storage and cleared on logout.
              urlPattern: /^https?:\/\/[^/]+\/api\/(?!announcements(?:\/|$)|system\/public-flow(?:\/|$)|health(?:\/|$)).*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)$/,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'images-cache',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 30 * 24 * 60 * 60,
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/src/services/storageService.ts') || id.includes('\\src\\services\\storageService.ts')) {
              return 'storage-core';
            }
            if (!id.includes('node_modules')) return;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/recharts/')) {
              return 'vendor-recharts';
            }
            if (
              id.includes('/d3-') ||
              id.includes('/internmap/') ||
              id.includes('/delaunator/') ||
              id.includes('/robust-predicates/') ||
              id.includes('/victory-vendor/')
            ) {
              return 'vendor-d3';
            }
            if (
              id.includes('/@reduxjs/toolkit/') ||
              id.includes('/react-redux/') ||
              id.includes('/redux/') ||
              id.includes('/immer/') ||
              id.includes('/reselect/')
            ) {
              return 'vendor-chart-state';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
          },
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'recharts',
        'canvas-confetti',
      ],
    },
    server: {
      // Allow localhost plus explicitly configured AI Studio dev/shared preview hosts and their validated pair
      allowedHosts: (() => {
        const hosts = ['localhost', '127.0.0.1'];
        const addTrustedPreviewHost = (rawHost: string) => {
          const host = rawHost.trim().toLowerCase().replace(/:\d+$/, '');
          if (!host) return;
          hosts.push(host);
          if (/^ais-dev-/i.test(host)) {
            hosts.push(host.replace(/^ais-dev-/i, 'ais-pre-'));
          } else if (/^ais-pre-/i.test(host)) {
            hosts.push(host.replace(/^ais-pre-/i, 'ais-dev-'));
          }
        };
        if (process.env.NG_ALLOWED_HOSTS) {
          for (const entry of process.env.NG_ALLOWED_HOSTS.split(',')) {
            addTrustedPreviewHost(entry);
          }
        }
        if (process.env.APP_URL) {
          try {
            addTrustedPreviewHost(new URL(process.env.APP_URL).hostname);
          } catch {
            // Ignore invalid APP_URL
          }
        }
        return Array.from(new Set(hosts));
      })(),
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {
        ignored: [
          '**/.data/**',
          '**/database.json',
          '**/*.tmp*',
          '**/*.tmp.*',
          '**/data/**',
          '**/cron_execution.lock',
        ],
      },
    },
  };
});
