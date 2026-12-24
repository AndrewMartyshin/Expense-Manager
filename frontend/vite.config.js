import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'API_');

  return {
    server: {
      proxy: {
        '/api': env.API_PROXY_TARGET || 'http://127.0.0.1:8080',
        '/docs': env.API_PROXY_TARGET || 'http://127.0.0.1:8080',
      },
    },
  };
});
