import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep REACT_APP_* working alongside VITE_* so existing .env files continue to work unchanged.
  envPrefix: ['VITE_', 'REACT_APP_'],
  server: {
    port: 3000,
    strictPort: false,
  },
  preview: {
    port: 3000,
  },
  build: {
    // Preserve CRA's output folder name so .gitignore and deployment configs stay compatible.
    outDir: 'build',
    sourcemap: false,
  },
});
