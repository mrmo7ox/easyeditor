import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

const BROWSER_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36'
const MAX_MEDIA_BYTES = 80 * 1024 * 1024
const JSON_CONTENT_TYPE = 'application/json'
const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8'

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

function resolveCurlBinary() {
  if (process.platform !== 'win32') return 'curl'
  const systemCurl = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'curl.exe')
  return existsSync(systemCurl) ? systemCurl : 'curl'
}

const CURL_BINARY = resolveCurlBinary()

// Node's fetch() is blocked by Cloudflare TLS fingerprinting on some of these sites; curl is not.
function curlFetch(url) {
  return new Promise((resolve, reject) => {
    execFile(
      CURL_BINARY,
      ['-sL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '3', '--max-filesize', String(MAX_MEDIA_BYTES), '--max-time', '15', '-A', BROWSER_USER_AGENT, '--', url],
      { encoding: 'buffer', maxBuffer: MAX_MEDIA_BYTES, windowsHide: true },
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

function extractEpidemicTracks(rawJson, isSfx) {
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

function extractGiphyResults(html) {
  const marker = '\\"initialGifs\\":['
  const idx = html.indexOf(marker)
  if (idx === -1) return []
  const tail = html.slice(idx + marker.length, idx + marker.length + 400000)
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

const SEARCH_ROUTES = {
  '/api/epidemic/music': {
    target: q => q ? `https://www.epidemicsound.com/json/search/tracks/?term=${encodeURIComponent(q)}` : 'https://www.epidemicsound.com/json/search/tracks/',
    extract: text => extractEpidemicTracks(text, false)
  },
  '/api/epidemic/sfx': {
    target: q => q ? `https://www.epidemicsound.com/json/search/sfx/?term=${encodeURIComponent(q)}` : 'https://www.epidemicsound.com/json/search/sfx/',
    extract: text => extractEpidemicTracks(text, true)
  },
  '/api/vlipsy/search': {
    target: q => q ? `https://vlipsy.com/search/${encodeURIComponent(q)}` : 'https://vlipsy.com',
    extract: extractVlipsyResults
  },
  '/api/myinstants/search': {
    target: q => q ? `https://www.myinstants.com/en/search/?name=${encodeURIComponent(q)}` : 'https://www.myinstants.com/en/trending/',
    extract: extractMyInstantsResults
  },
  '/api/giphy/search': {
    target: q => q ? `https://giphy.com/search/${encodeURIComponent(q)}` : 'https://giphy.com/trending',
    extract: extractGiphyResults
  }
}

const PROXY_MEDIA_PATH = '/api/proxy-media'

function jsonResponse(status, payload) {
  return { status, contentType: JSON_CONTENT_TYPE, body: JSON.stringify(payload) }
}

function textResponse(status, message) {
  return { status, contentType: TEXT_CONTENT_TYPE, body: message }
}

async function handleSearch(route, searchParams) {
  try {
    const q = (searchParams.get('q') || '').trim()
    const buf = await curlFetch(route.target(q))
    return jsonResponse(200, { results: route.extract(buf.toString('utf8')) })
  } catch {
    return jsonResponse(502, { error: 'Search failed' })
  }
}

async function handleProxyMedia(searchParams) {
  const target = searchParams.get('url')
  if (!target) return textResponse(400, 'Missing url parameter')
  let parsed
  try {
    parsed = new URL(target)
  } catch {
    return textResponse(400, 'Invalid url parameter')
  }
  if (parsed.protocol !== 'https:' || !isAllowedMediaHost(parsed.hostname)) {
    return textResponse(403, 'Host not allowed')
  }
  try {
    const buf = await curlFetch(parsed.href)
    return { status: 200, contentType: contentTypeForUrl(parsed.href), body: buf }
  } catch {
    return textResponse(502, 'Proxy fetch failed')
  }
}

export function isMediaApiPath(pathname) {
  return pathname === PROXY_MEDIA_PATH || Object.hasOwn(SEARCH_ROUTES, pathname)
}

export async function handleMediaApiRequest(requestUrl) {
  if (requestUrl.pathname === PROXY_MEDIA_PATH) return handleProxyMedia(requestUrl.searchParams)
  const route = Object.hasOwn(SEARCH_ROUTES, requestUrl.pathname) ? SEARCH_ROUTES[requestUrl.pathname] : null
  if (!route) return textResponse(404, 'Not found')
  return handleSearch(route, requestUrl.searchParams)
}
