import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // In local dev, proxy /api to the backend.
  // VITE_API_BASE_URL is only needed for production builds (S3 → ECS).
  const backendUrl = env.VITE_API_BASE_URL || 'http://localhost:3001';

  const buildTime = new Date().toISOString();

  // Semver version from package.json
  const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8'));
  const semver: string = pkg.version;

  // Short git commit hash (7 chars), falls back to 'local' if git isn't available
  let gitHash = 'local';
  try {
    gitHash = execSync('git rev-parse --short=7 HEAD').toString().trim();
  } catch {
    // not a git repo or git not available
  }

  const buildVersion = `${semver}+${gitHash}`;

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
