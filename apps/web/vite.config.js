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
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  resolve: {
    // Monorepo has more than one copy of React installed; force a single copy
    // so libraries like recharts/react-redux share the app's React instance.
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