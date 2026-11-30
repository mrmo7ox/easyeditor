import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { handleMediaApiRequest, isMediaApiPath } from './server/mediaRoutes.js'

function mediaApiPlugin() {
  return {
    name: 'media-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const requestUrl = new URL(req.url, 'http://localhost')
        if (!isMediaApiPath(requestUrl.pathname)) return next()
        const result = await handleMediaApiRequest(requestUrl)
        res.statusCode = result.status
        res.setHeader('Content-Type', result.contentType)
        res.end(result.body)
      })
    }
  }
}

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))

export default defineConfig({
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version)
  },
  plugins: [react(), mediaApiPlugin()],
})
