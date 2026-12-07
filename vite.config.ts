import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Rebuild Tracker',
        short_name: 'Rebuild',
        description: 'Track rebuilding a mixed-up brick collection',
        theme_color: '#dc2626',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        // Fonts: only the Latin files, so the app looks right offline without caching every alphabet.
        globPatterns: ['**/*.{js,css,html,svg,png}', '**/inter-latin-wght-normal-*.woff2', '**/space-grotesk-latin-*-normal-*.woff2'],
        runtimeCaching: [
          {
            // Part and set images from Rebrickable's CDN, cached for offline use.
            urlPattern: /^https:\/\/cdn\.rebrickable\.com\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'rebrickable-images',
              expiration: { maxEntries: 5000, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'node',
    setupFiles: ['src/test-setup.ts'],
    include: ['src/**/*.test.ts'], // e2e/ is run by Playwright, not Vitest
  },
})
