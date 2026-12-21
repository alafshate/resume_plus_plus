import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // ProRun uses 1420; a separate port lets both apps run in development at once.
  server: { port: 1430, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
});
