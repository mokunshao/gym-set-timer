import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // 用相对路径引用资源：同一份产物既能部署到根路径（Cloudflare Pages），
  // 也能部署到子路径（GitHub Pages 项目站点跑在 /<repo>/ 下）
  base: './',
})
