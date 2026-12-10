import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// No GitHub Pages o app fica em /AIChess/; localmente, na raiz.
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'AIChess',
        short_name: 'AIChess',
        description: 'Treino de táticas de xadrez com currículo, revisão espaçada e Woodpecker.',
        lang: 'pt-BR',
        theme_color: '#1f2328',
        background_color: '#1f2328',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
        globIgnores: ['packs/**'],
        navigateFallback: `${base}index.html`,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/packs/manifest.json'),
            handler: 'NetworkFirst',
            options: { cacheName: 'packs-manifest' },
          },
          {
            // ?v=<versão do manifesto>: CacheFirst é seguro, a versão nova tem outra URL
            urlPattern: ({ url }) => url.pathname.includes('/packs/') && url.searchParams.has('v'),
            handler: 'CacheFirst',
            options: { cacheName: 'packs', expiration: { maxEntries: 60 } },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node' },
});
