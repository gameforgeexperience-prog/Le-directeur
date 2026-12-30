import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // GitHub Pages serves this project from /Le-directeur/; local dev stays at /.
  base: process.env.GITHUB_ACTIONS ? '/Le-directeur/' : '/',
  plugins: [react(), tailwindcss()],
})
