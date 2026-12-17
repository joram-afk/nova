import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
// @ts-expect-error plain JS plugin
import { novaThemes } from './themes.plugin.mjs'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        // The big libraries change rarely, so they are kept in their own files. After an update, a phone downloads only the
        // app's own code again, and the libraries come from its cache.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react'
          if (id.includes('@supabase')) return 'vendor-supabase'
          return undefined
        }
      }
    }
  },
  plugins: [
    novaThemes(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png'], // kept for offline use, so the icon shows even without a connection
      manifest: {
        name: 'NOVA COPILOT',
        short_name: 'NOVA',
        description: 'AI assistant for meetings and interviews',
        theme_color: '#0b0d12',
        background_color: '#0b0d12',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      }
    })
  ]
})
