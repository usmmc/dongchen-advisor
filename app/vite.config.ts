import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'vendor-react';
          }
          if (
            id.includes('node_modules/tone') ||
            id.includes('node_modules/standardized-audio-context') ||
            id.includes('node_modules/automation-events')
          ) {
            return 'vendor-audio';
          }
          if (id.includes('/src/lib/globeEngine') || id.includes('/src/lib/silkDustEngine')) {
            return 'engine-visual';
          }
          return undefined;
        }
      }
    }
  }
});
