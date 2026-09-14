import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execFile } from 'node:child_process'

const BROWSER_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'

function isAllowedMediaHost(hostname) {
  return hostname === 'www.myinstants.com'
    || hostname === 'myinstants.com'
    || hostname === 'giphy.com'
    || hostname.endsWith('.giphy.com')
    || hostname === 'vlipsy.com'
    || hostname.endsWith('.vlipsy.com')
    || hostname === 'epidemicsound.com'
    || hostname.endsWith('.epidemicsound.com')
}

const EXT_CONTENT_TYPE = {
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
}

function contentTypeForUrl(urlStr) {
  const match = urlStr.match(/\.[a-z0-9]+(?:\?|#|$)/i)
  const ext = match ? match[0].replace(/[?#].*$/, '').toLowerCase() : ''
  return EXT_CONTENT_TYPE[ext] || 'application/octet-stream'
}

// Node's own fetch() gets blocked by Cloudflare's bot-detection (TLS fingerprinting)
// on some of these sites even with a normal browser User-Agent — curl's TLS stack
// isn't flagged the same way, so requests are shelled out to it instead.
function curlFetch(url) {
  return new Promise((resolve, reject) => {
    execFile(
      'curl',
      ['-sL', '--max-time', '15', '-A', BROWSER_USER_AGENT, url],
      { encoding: 'buffer', maxBuffer: 80 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(err)
        resolve(stdout)
      }
    )
  })
}

function extractMyInstantsResults(html) {
  const results = []
  const seen = new Set()
  const re = /onclick="play\('([^']+)'\s*,\s*'[^']*'\s*,\s*'[^']*'\)"\s+title="Play ([^"]+) sound"/g
  let m
  while ((m = re.exec(html))) {
    const mp3Path = m[1]
    if (seen.has(mp3Path)) continue
    seen.add(mp3Path)
    results.push({
      name: m[2].replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"'),
      mp3Url: new URL(mp3Path, 'https://www.myinstants.com').href
    })
    if (results.length >= 40) break
  }
  return results
}

function extractEpidemicTracks(rawJson, isSfx = false) {
  try {
    const data = JSON.parse(rawJson)
    const tracksObj = data?.entities?.tracks || {}
    return Object.values(tracksObj).map(t => {
      const audioUrl = t.stems?.full?.lqMp3Url || null
      const artist = t.creatives?.mainArtists?.[0]?.name || t.creatives?.composers?.[0]?.name || ''
      return {
        id: String(t.id),
        title: t.title || (isSfx ? 'Sound Effect' : 'Music Track'),
        artist,
        duration: t.length || (t.durationMs ? Math.round(t.durationMs / 1000) : 0),
        bpm: t.bpm || null,
        category: t.genres?.[0]?.displayTag || t.genres?.[0]?.tag || '',
        audioUrl,
        imageUrl: t.cover || t.imageUrl || null,
        type: isSfx ? 'sfx' : 'music'
      }
    }).filter(t => t.audioUrl)
  } catch {
    return []
  }
}

// Giphy's own site (not the developer API, which needs a registered key) server-renders
// each page's results into an `initialGifs` array inside a Next.js RSC payload, itself
// JSON-escaped as a string literal in the HTML. Rather than reconstructing valid JSON
// out of that (risky with arbitrary title text), each result object is split out by its
// leading `{"type":"gif"` marker and the few fields needed are pulled out individually.
function extractGiphyResults(html) {
  const marker = '\\"initialGifs\\":['
  const idx = html.indexOf(marker)
  if (idx === -1) return []
  const tail = html.slice(idx + marker.length, idx + marker.length + 400000)
  // Two different shapes show up depending on the page (search vs. trending): entries
  // start with either `{"type":"gif","id":"..."` or plain `{"id":"..."`. Splitting on
  // either boundary, and reading the "mp4"/"fixed_width" fields regardless of how deep
  // they're nested inside each entry (the field names alone are enough), handles both.
  const chunks = tail.split(/\{\\"(?:type\\":\\"gif\\",\\"id|id)\\":\\"/)
  const results = []
  for (const chunk of chunks.slice(1, 41)) {
    const idMatch = chunk.match(/^([^\\]+)\\"/)
    const titleMatch = chunk.match(/\\"title\\":\\"([^\\]*)\\"/)
    const mp4Match = chunk.match(/\\"mp4\\":\\"([^\\]+)\\"/)
    const thumbMatch = chunk.match(/\\"fixed_width\\":\{[^}]*?\\"url\\":\\"([^\\]+)\\"/)
    if (idMatch && mp4Match) {
      results.push({
        id: idMatch[1],
        title: (titleMatch?.[1] || 'GIF').replace(/\\\\u0026/g, '&'),
        mp4Url: mp4Match[1],
        thumbnailUrl: thumbMatch ? thumbMatch[1] : mp4Match[1]
      })
    }
  }
  return results
}

function extractVlipsyResults(html) {
  const marker = '\\"initialData\\":{\\"data\\":['
  const idx = html.indexOf(marker)
  const altMarker = '"initialData":{"data":['
  const altIdx = html.indexOf(altMarker)
  if (idx === -1 && altIdx === -1) return []

  const startIdx = idx !== -1 ? idx + marker.length : altIdx + altMarker.length
  const slice = html.slice(startIdx, startIdx + 800000)
  const chunks = slice.split(/(?:\{\\"id\\":\\"|\{"id":")/)
  const results = []
  const seen = new Set()

  for (const chunk of chunks.slice(1)) {
    const idMatch = chunk.match(/^([a-zA-Z0-9]+)/)
    if (!idMatch) continue
    const id = idMatch[1]
    if (seen.has(id)) continue
    seen.add(id)

    const titleMatch = chunk.match(/(?:\\"title\\":\\"|"title":")([^"\\]+)/)
    const durationMatch = chunk.match(/(?:\\"duration\\":|"duration":)([0-9.]+)/)
    const mp4Match = chunk.match(/https:(?:\\\/\\\/|\/\/)cdn\.vlipsy\.com(?:\\\/|\/)clips(?:\\\/|\/)[a-zA-Z0-9]+(?:\\\/|\/)(?:480p|360p|720p)-watermark\.mp4\?token=[a-zA-Z0-9_]+/i)
      || chunk.match(/https:(?:\\\/\\\/|\/\/)cdn\.vlipsy\.com(?:\\\/|\/)clips(?:\\\/|\/)[a-zA-Z0-9]+(?:\\\/|\/)[^"\\]+\.mp4(?:\?token=[a-zA-Z0-9_]+)?/i)
    const thumbMatch = chunk.match(/https:(?:\\\/\\\/|\/\/)cdn\.vlipsy\.com(?:\\\/|\/)clips(?:\\\/|\/)[a-zA-Z0-9]+(?:\\\/|\/)(?:thumbnail|preview-small|preview)\.(?:webp|jpg|png)/i)

    if (id && mp4Match) {
      const cleanMp4 = mp4Match[0].replace(/\\/g, '')
      const cleanThumb = thumbMatch ? thumbMatch[0].replace(/\\/g, '') : cleanMp4
      results.push({
        id,
        title: (titleMatch?.[1] || 'Clip').replace(/\\\\u0026/g, '&'),
        duration: durationMatch ? parseFloat(durationMatch[1]) : 5,
        mp4Url: cleanMp4,
        thumbnailUrl: cleanThumb
      })
    }
  }
  return results
}

// Dev-only backend for the search-and-add-to-timeline panels (Sound Effects, GIFs, Clips, Music).
// Browsers block cross-origin fetches to these sites (no CORS headers on their side),
// so this runs the fetch server-side (a plain HTTP client has no CORS restriction)
// and hands the result back to the client with permissive CORS headers. This only
// exists in `npm run dev` — a production deployment needs this same logic hosted
// somewhere (a small serverless function, an Express server, etc.) for these panels
// to work after a static `vite build`.
function searchAndMediaProxyPlugin() {
  return {
    name: 'search-and-media-proxy',
    configureServer(server) {
      server.middlewares.use('/api/epidemic/music', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const q = (url.searchParams.get('q') || '').trim()
          const target = q
            ? `https://www.epidemicsound.com/json/search/tracks/?term=${encodeURIComponent(q)}`
            : 'https://www.epidemicsound.com/json/search/tracks/'
          const buf = await curlFetch(target)
          const results = extractEpidemicTracks(buf.toString('utf8'), false)
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify({ results }))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Search failed', detail: String(err) }))
        }
      })

      server.middlewares.use('/api/epidemic/sfx', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const q = (url.searchParams.get('q') || '').trim()
          const target = q
            ? `https://www.epidemicsound.com/json/search/sfx/?term=${encodeURIComponent(q)}`
            : 'https://www.epidemicsound.com/json/search/sfx/'
          const buf = await curlFetch(target)
          const results = extractEpidemicTracks(buf.toString('utf8'), true)
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify({ results }))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Search failed', detail: String(err) }))
        }
      })

      server.middlewares.use('/api/vlipsy/search', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const q = (url.searchParams.get('q') || '').trim()
          const target = q
            ? `https://vlipsy.com/search/${encodeURIComponent(q)}`
            : 'https://vlipsy.com'
          const buf = await curlFetch(target)
          const results = extractVlipsyResults(buf.toString('utf8'))
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify({ results }))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Search failed', detail: String(err) }))
        }
      })

      server.middlewares.use('/api/myinstants/search', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const q = (url.searchParams.get('q') || '').trim()
          const target = q
            ? `https://www.myinstants.com/en/search/?name=${encodeURIComponent(q)}`
            : 'https://www.myinstants.com/en/trending/'
          const buf = await curlFetch(target)
          const results = extractMyInstantsResults(buf.toString('utf8'))
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify({ results }))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Search failed', detail: String(err) }))
        }
      })

      server.middlewares.use('/api/giphy/search', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const q = (url.searchParams.get('q') || '').trim()
          const target = q
            ? `https://giphy.com/search/${encodeURIComponent(q)}`
            : 'https://giphy.com/trending'
          const buf = await curlFetch(target)
          const results = extractGiphyResults(buf.toString('utf8'))
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify({ results }))
        } catch (err) {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'Search failed', detail: String(err) }))
        }
      })

      server.middlewares.use('/api/proxy-media', async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const target = url.searchParams.get('url')
          if (!target) {
            res.statusCode = 400
            res.end('Missing url parameter')
            return
          }
          const parsed = new URL(target)
          if (parsed.protocol !== 'https:' || !isAllowedMediaHost(parsed.hostname)) {
            res.statusCode = 403
            res.end('Host not allowed')
            return
          }
          const buf = await curlFetch(target)
          res.setHeader('Content-Type', contentTypeForUrl(target))
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(buf)
        } catch (err) {
          res.statusCode = 502
          res.end('Proxy fetch failed: ' + String(err))
        }
      })
    }
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), searchAndMediaProxyPlugin()],
})
