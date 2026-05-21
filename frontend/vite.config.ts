import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // In local dev, proxy /api to the backend.
  // VITE_API_BASE_URL is only needed for production builds (S3 → ECS).
  const backendUrl = env.VITE_API_BASE_URL || 'http://localhost:3001';

  const buildTime = new Date().toISOString();
  const buildVersion = env.BUILD_VERSION || 'dev';

  return {
    plugins: [react()],
    define: {
      __BUILD_VERSION__: JSON.stringify(buildVersion),
      __BUILD_TIME__: JSON.stringify(buildTime),
    },
    server: {
      proxy: {
        '/api': {
          target: backendUrl,
          changeOrigin: true,
        },
      },
    },
  };
});
