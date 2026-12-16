import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages serves the repo at /<repo>/; override with BASE_PATH for a custom domain.
const base = process.env.BASE_PATH ?? '/signet/'

export default defineConfig({
  base,
  plugins: [tailwindcss(), tanstackStart({ prerender: { enabled: true, failOnError: true } }), viteReact()],
})
