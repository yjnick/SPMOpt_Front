import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 开发期把 /api 与 /ws 代理到后端（默认 http://localhost:8000），前端代码里用相对路径即可。
// 生产构建若前后端不同源，设置 VITE_API_BASE 指向后端地址。
const BACKEND = process.env.SPMOPT_BACKEND ?? 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  // 显式指定空 PostCSS 配置，避免 Vite 向上级目录查找到无关的 postcss.config
  css: { postcss: { plugins: [] } },
  server: {
    port: 5190,
    strictPort: true,
    host: true,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/ws': { target: BACKEND.replace(/^http/, 'ws'), ws: true },
    },
  },
});
