// What the published site needs besides the app itself, made at build time:
//
//   robots.txt and sitemap.xml   (sitemap only when SITE_URL is known)
//   link previews                (Open Graph / Twitter tags: title, text, picture; without
//                                 SITE_URL the picture's address is the one the page is
//                                 served from, written in by Caddy as it serves the page)
//   a Content-Security-Policy    (a <meta> tag: scripts only from this site, plus the
//                                 page's own small inline script by its hash, and
//                                 requests only to this site and the backend; and
//                                 Google's sign-in script, button and window)
//
// Settings, read from the environment or frontend/.env.production:
//   SITE_URL           the site's public address, e.g. https://inscriptions.example.org
//   VITE_BACKEND_URL   the backend's address (also used by the app itself), or a
//                      folder of this site such as /api (deploy/: one server, one address)
// Nothing here runs in development (npm run dev), where Vite injects its own scripts.

import { createHash } from 'node:crypto'
import { loadEnv } from 'vite'

const TITLE = 'Tamil Inscription Reading System | Central Institute of Classical Tamil'
const TEXT = 'Read Tamil inscriptions from a photograph: the letters as carved, in modern Tamil and in English. A free service of the Central Institute of Classical Tamil, Chennai.'
const PAGES = ['/', '/privacy.html', '/terms.html']

const origin = url => { try { const o = new URL(url).origin; return o && o !== 'null' ? o : null } catch { return null } }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export default function sitePlugin() {
  let env = {}
  let base = '/'
  return {
    name: 'cict-site',
    apply: 'build',
    configResolved(config) {
      env = { ...loadEnv(config.mode, config.envDir || process.cwd(), ''), ...process.env }
      base = config.base && config.base.startsWith('/') ? config.base : '/'
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const site = (env.SITE_URL || '').replace(/\/+$/, '')
        // the reading service: another address, or a folder of this one ('/api'), which 'self' covers
        const service = env.VITE_BACKEND_URL || 'http://localhost:8000'
        const backend = service.startsWith('/') ? null : origin(service)

        // the hash of every inline script, exactly as the browser will read it: a browser turns
        // every CR LF (and lone CR) into LF before it hashes, so a file saved with Windows line
        // endings would otherwise get a hash that never matches and its script would be blocked
        const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
          .map(m => `'sha256-${createHash('sha256').update(m[1].replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`)
        // "Sign in with Google" (src/account/GoogleButton.jsx): Google's script, its
        // button and its sign-in window, fetched only where the server has a Google
        // client ID and only once a sign-in form is open
        const google = 'https://accounts.google.com/gsi/'
        const csp = [
          "default-src 'self'",
          // 'wasm-unsafe-eval': the 3D models' geometry is unpacked by a small WebAssembly decoder (meshopt)
          `script-src 'self' ${hashes.join(' ')} 'wasm-unsafe-eval' ${google}client`,
          `style-src 'self' 'unsafe-inline' ${google}style`,
          "img-src 'self' data: blob:",
          "font-src 'self' data:",
          `frame-src ${google}`,
          // blob: and data: — the 3D models' textures are unpacked in the page
          `connect-src 'self' ${backend || ''} blob: data: ${google}`.replace(/\s+/g, ' ').trim(),
          "media-src 'self' blob: data:",
          "worker-src 'self' blob:",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ')

        const tags = [
          `<meta http-equiv="Content-Security-Policy" content="${esc(csp)}" />`,
          '<meta name="referrer" content="strict-origin-when-cross-origin" />',
          '<meta property="og:type" content="website" />',
          '<meta property="og:site_name" content="Tamil Inscription Reading System" />',
          `<meta property="og:title" content="${esc(TITLE)}" />`,
          `<meta property="og:description" content="${esc(TEXT)}" />`,
          '<meta property="og:locale" content="en_IN" />',
          '<meta property="og:locale:alternate" content="ta_IN" />',
          '<meta name="twitter:card" content="summary_large_image" />',
          `<meta name="twitter:title" content="${esc(TITLE)}" />`,
          `<meta name="twitter:description" content="${esc(TEXT)}" />`,
        ]
        // a link preview's picture needs a full address: SITE_URL's, or else the address
        // the page is served from, which Caddy writes in as it serves it (deploy/Caddyfile:
        // its templates use [[ ]]); served some other way, the preview has no picture
        const home = site ? `${site}/` : `https://[[.Host]]${base}`
        const picture = `${home}images/og-image.jpg`
        const alt = 'Tamil Inscription Reading System, in English and Tamil, over a blue sky, with the name of the Central Institute of Classical Tamil'
        if (site) tags.push(`<link rel="canonical" href="${esc(home)}" />`)
        tags.push(
          `<meta property="og:url" content="${esc(home)}" />`,
          `<meta property="og:image" content="${esc(picture)}" />`,
          '<meta property="og:image:type" content="image/jpeg" />',
          '<meta property="og:image:width" content="1200" />',
          '<meta property="og:image:height" content="630" />',
          `<meta property="og:image:alt" content="${esc(alt)}" />`,
          `<meta name="twitter:image" content="${esc(picture)}" />`,
          `<meta name="twitter:image:alt" content="${esc(alt)}" />`,
        )
        // right after the character set (which must stay in the first 1024 bytes),
        // before every script and style, so the policy covers them all
        const block = tags.join('\n    ')
        return /<meta charset[^>]*>/i.test(html)
          ? html.replace(/(<meta charset[^>]*>)/i, `$1\n    ${block}`)
          : html.replace(/<head>/i, `<head>\n    ${block}`)
      },
    },
    generateBundle() {
      const site = (env.SITE_URL || '').replace(/\/+$/, '')
      const robots = ['User-agent: *', 'Allow: /', '']
      if (site) {
        robots.push(`Sitemap: ${site}/sitemap.xml`, '')
        const today = new Date().toISOString().slice(0, 10)
        const urls = PAGES.map(p => `  <url><loc>${site}${p}</loc><lastmod>${today}</lastmod></url>`).join('\n')
        this.emitFile({
          type: 'asset', fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
        })
      } else {
        this.warn('SITE_URL is not set: no sitemap.xml, and link previews take their address from Caddy as it serves the page. Set it for the published build.')
      }
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots.join('\n') })
    },
  }
}
