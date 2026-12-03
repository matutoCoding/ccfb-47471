import { defineConfig } from 'vite';

// 拖网网形仿真：纯前端 SPA，无运行时第三方依赖。
// 物理内核为无 DOM 依赖的 TypeScript  typed-array 求解器，可被 Node 校准脚本复用。
export default defineConfig({
  base: './',
  server: {
    port: 5180,
    host: '127.0.0.1',
    strictPort: false,
  },
  preview: {
    port: 4173,
    host: '127.0.0.1',
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000,
  },
});
