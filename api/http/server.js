import http from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { listOperations, runOperation } from '../core/operations.js'
import { ApiError, toErrorPayload } from '../core/errors.js'
import { resolveConfigDir } from '../core/paths.js'
import { createServices } from '../core/services.js'
import { readPackageVersion } from '../core/version.js'

const HOST = '127.0.0.1'
const PORT = Number(process.env.EASYEDITOR_API_PORT) || 47615
const MAX_BODY_BYTES = 1024 * 1024
const OPERATION_ROUTE = /^\/v1\/operations\/([a-z_]{1,64})$/
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`])

async function loadOrCreateToken() {
  if (process.env.EASYEDITOR_API_TOKEN) return process.env.EASYEDITOR_API_TOKEN
  const tokenPath = path.join(resolveConfigDir(), 'token')
  try {
    const existing = (await fs.readFile(tokenPath, 'utf8')).trim()
    if (existing.length >= 32) return existing
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err
  }
  await fs.mkdir(path.dirname(tokenPath), { recursive: true })
  const token = randomBytes(32).toString('hex')
  await fs.writeFile(tokenPath, token, { mode: 0o600 })
  return token
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  })
  res.end(json)
}

function tokensMatch(expected, header) {
  const match = typeof header === 'string' ? header.match(/^Bearer\s+(.+)$/i) : null
  if (!match) return false
  const given = Buffer.from(match[1].trim())
  const wanted = Buffer.from(expected)
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const type = req.headers['content-type'] || ''
    if (!type.toLowerCase().startsWith('application/json')) {
      reject(new ApiError('unsupported_media_type', 'Send the operation input as application/json', 415))
      return
    }
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new ApiError('payload_too_large', 'Request body is larger than 1 MB', 413))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (size === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new ApiError('invalid_json', 'Request body is not valid JSON', 400))
      }
    })
    req.on('error', reject)
  })
}

function rejectUntrustedRequest(req) {
  if (!ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase())) return new ApiError('forbidden', 'Invalid Host header', 403)
  if (req.headers.origin) return new ApiError('forbidden', 'Browser requests are not accepted', 403)
  return null
}

async function handleRequest(req, res, { token, services }) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`)
  const rejection = rejectUntrustedRequest(req)
  if (rejection) throw rejection
  if (req.method === 'GET' && url.pathname === '/v1/health') {
    sendJson(res, 200, { ok: true, name: 'easyeditor', version: readPackageVersion() })
    return
  }
  if (!tokensMatch(token, req.headers.authorization)) throw new ApiError('unauthorized', 'Missing or invalid bearer token', 401)
  if (req.method === 'GET' && url.pathname === '/v1/operations') {
    sendJson(res, 200, { ok: true, result: listOperations() })
    return
  }
  const match = url.pathname.match(OPERATION_ROUTE)
  if (!match) throw new ApiError('not_found', 'Unknown route. Use GET /v1/operations or POST /v1/operations/<name>.', 404)
  if (req.method !== 'POST') throw new ApiError('method_not_allowed', 'Use POST to run an operation', 405)
  const input = await readJsonBody(req)
  const result = await runOperation(match[1], input, services)
  sendJson(res, 200, { ok: true, result })
}

async function main() {
  const token = await loadOrCreateToken()
  const services = createServices()
  const server = http.createServer((req, res) => {
    const started = Date.now()
    handleRequest(req, res, { token, services })
      .catch((err) => {
        const payload = toErrorPayload(err)
        if (payload.code === 'internal_error') console.error('[easyeditor-api]', err)
        if (!res.headersSent) sendJson(res, payload.status, { ok: false, error: { code: payload.code, message: payload.message } })
      })
      .finally(() => console.error(`[easyeditor-api] ${req.method} ${req.url} ${res.statusCode} ${Date.now() - started}ms`))
  })
  server.requestTimeout = 0
  server.listen(PORT, HOST, () => {
    console.error(`[easyeditor-api] Listening on http://${HOST}:${PORT}`)
    console.error(`[easyeditor-api] Projects folder: ${services.repo.rootDir}`)
    console.error(`[easyeditor-api] Token file: ${process.env.EASYEDITOR_API_TOKEN ? '(from EASYEDITOR_API_TOKEN)' : path.join(resolveConfigDir(), 'token')}`)
  })
}

main().catch((err) => {
  console.error('[easyeditor-api] Failed to start:', err)
  process.exit(1)
})
