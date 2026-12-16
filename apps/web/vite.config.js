import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
  ],
  // Production output consumed by apps/web/Dockerfile (nginx) and Coolify static/nginx builds.
  // `npm run build` also runs scripts/seo-postbuild.mjs (sitemap + prerendered public HTML).
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('leaflet') || id.includes('react-leaflet')) return 'maps';
          if (id.includes('recharts') || id.includes('d3-')) return 'charts';
          if (id.includes('socket.io')) return 'realtime';
          if (id.includes('lucide-react')) return 'icons';
          if (id.includes('axios')) return 'http';
          if (id.includes('react-router')) return 'router';
          if (id.includes('react-dom') || id.includes('/react/')) return 'react-vendor';
          return 'vendor';
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
  resolve: {
    dedupe: ['react', 'react-dom', 'react-redux', 'use-sync-external-store'],
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@repo/ui': path.resolve(import.meta.dirname, '../../packages/ui'),
      '@repo/shared': path.resolve(import.meta.dirname, '../../packages/shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
});