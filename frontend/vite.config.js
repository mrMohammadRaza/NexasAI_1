import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Supabase's Vercel integration provides NEXT_PUBLIC_* variables.
  // Only public-prefixed variables are exposed to browser code.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_', 'SUPABASE_PUBLISHABLE_KEY'],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000',
      '/socket.io': {
        target: 'http://localhost:5000',
        ws: true
      }
    }
  }
});
