import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import sitePlugin from './vite-site-plugin.js'

// Where the site lives on its server: its own address ('/', the default) or a
// folder of a larger site, e.g. BASE_PATH=/inscriptions/ for cict.in/inscriptions/.
const base = `/${(process.env.BASE_PATH || '').replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/')

// Which version of the site a browser error came from (shell/reportError.js):
// APP_VERSION if the build sets it, otherwise the day of the build.
const build = (process.env.APP_VERSION || new Date().toISOString().slice(0, 10)).slice(0, 40)

export default defineConfig({
  base,
  define: { __BUILD__: JSON.stringify(build) },
  plugins: [
    react(),
    tailwindcss(),
    sitePlugin(), // robots.txt, sitemap, link previews, security policy (build only)
  ],
  server: {
    proxy: {
      // the reading service on the same address, as on the Institute's server (deploy/)
      [`${base}api`]: {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (path) => path.slice(`${base}api`.length) || '/',
      },
    },
  },
})
