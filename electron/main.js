import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleMediaApiRequest } from '../server/mediaRoutes.js'
import { createProjectStore, isValidProjectId } from './projectStore.js'
import { AGENT_RENDER_QUERY, createAgentRenderSession, loadAgentRenderJob, readAgentRenderJobPath, registerAgentRenderIpc } from './agentRender.js'
import { createProjectWatcher } from './projectWatcher.js'
import { registerYoutubeIpc } from './youtubeIpc.js'

const APP_SCHEME = 'app'
const APP_HOST = 'editor'
const PACKAGED_APP_URL = `${APP_SCHEME}://${APP_HOST}/`
const ELECTRON_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(ELECTRON_DIR, '..')
const DIST_DIR = path.join(ROOT_DIR, 'dist')
const INDEX_FILE = path.join(DIST_DIR, 'index.html')
const AGENT_RENDER_JOB_PATH = readAgentRenderJobPath(process.argv)
const IS_AGENT_RENDER = AGENT_RENDER_JOB_PATH !== null
const IS_DEV_MODE = !IS_AGENT_RENDER && !app.isPackaged && process.argv.includes('--dev')
const OPEN_PROJECT_PREFIX = '--open-project='
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])

const MEDIA_HOST_SOURCES = 'https://*.giphy.com https://giphy.com https://*.vlipsy.com https://*.epidemicsound.com https://www.myinstants.com https://myinstants.com'

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: ${MEDIA_HOST_SOURCES} https://i.ytimg.com`,
  `media-src 'self' data: blob: ${MEDIA_HOST_SOURCES}`,
  "connect-src 'self' data: blob: https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'none'"
].join('; ')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.onnx': 'application/octet-stream'
}

app.setName('EasyEditor')

protocol.registerSchemesAsPrivileged([{
  scheme: APP_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true }
}])

let mainWindow = null
let devServer = null
let appBaseUrl = PACKAGED_APP_URL
let projectStore = null
let projectWatcher = null
let youtubeJobs = null
let pendingOpenProjectId = null

function isAppUrl(url) {
  try {
    const parsed = new URL(url)
    const base = new URL(appBaseUrl)
    return parsed.protocol === base.protocol && parsed.host === base.host
  } catch {
    return false
  }
}

function openExternalSafely(url) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') shell.openExternal(parsed.href)
  } catch {
    return
  }
}

function plainResponse(status, message) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

function resolveDistPath(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const relative = decoded === '/' ? 'index.html' : `.${decoded}`
  const resolved = path.resolve(DIST_DIR, relative)
  return resolved.startsWith(DIST_DIR + path.sep) ? resolved : null
}

async function readDistFile(filePath) {
  try {
    return { filePath, body: await fs.readFile(filePath) }
  } catch (err) {
    if (err?.code !== 'ENOENT' && err?.code !== 'EISDIR') throw err
    if (path.extname(filePath)) return null
    return { filePath: INDEX_FILE, body: await fs.readFile(INDEX_FILE) }
  }
}

async function serveDistFile(pathname) {
  const filePath = resolveDistPath(pathname)
  if (!filePath) return plainResponse(403, 'Forbidden')
  const file = await readDistFile(filePath)
  if (!file) return plainResponse(404, 'Not found')
  return new Response(file.body, {
    status: 200,
    headers: {
      'Content-Type': MIME_TYPES[path.extname(file.filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

async function serveMediaApi(request, requestUrl) {
  if (request.method !== 'GET') return plainResponse(405, 'Method not allowed')
  const result = await handleMediaApiRequest(requestUrl)
  return new Response(result.body, {
    status: result.status,
    headers: { 'Content-Type': result.contentType, 'X-Content-Type-Options': 'nosniff' }
  })
}

async function handleAppProtocol(request) {
  try {
    const requestUrl = new URL(request.url)
    if (requestUrl.host !== APP_HOST) return plainResponse(404, 'Not found')
    if (requestUrl.pathname.startsWith('/api/')) return serveMediaApi(request, requestUrl)
    return serveDistFile(requestUrl.pathname)
  } catch {
    return plainResponse(500, 'Internal error')
  }
}

function assertTrustedSender(event) {
  const senderUrl = event.senderFrame?.url
  if (!senderUrl || !isAppUrl(senderUrl)) throw new Error('Untrusted sender')
}

function handleTrusted(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event)
    return handler(...args, event)
  })
}

function registerProjectIpc() {
  handleTrusted('projects:list', () => projectStore.listProjects())
  handleTrusted('projects:load', (projectId) => projectStore.loadProject(projectId))
  handleTrusted('projects:save', (projectId, json) => projectStore.saveProject(projectId, json))
  handleTrusted('projects:delete', (projectId) => projectStore.deleteProject(projectId))
  handleTrusted('projects:has-media', (projectId, fileName, size) => projectStore.hasMedia(projectId, fileName, size))
  handleTrusted('projects:write-media', (projectId, fileName, data) => projectStore.writeMedia(projectId, fileName, data))
  handleTrusted('projects:read-media', (projectId, fileName) => projectStore.readMedia(projectId, fileName))
  handleTrusted('projects:location', (projectId) => projectStore.getProjectLocation(projectId))
  handleTrusted('projects:open-folder', async () => {
    const folder = await projectStore.ensureRoot()
    const error = await shell.openPath(folder)
    if (error) throw new Error('Could not open the projects folder')
  })
  handleTrusted('projects:watch', (projectId) => projectWatcher?.watchProject(typeof projectId === 'string' ? projectId : null))
  handleTrusted('projects:take-open-request', () => {
    const projectId = pendingOpenProjectId
    pendingOpenProjectId = null
    return projectId
  })
}

function readOpenProjectArg(argv) {
  const arg = argv.find(value => typeof value === 'string' && value.startsWith(OPEN_PROJECT_PREFIX))
  const projectId = arg ? arg.slice(OPEN_PROJECT_PREFIX.length) : null
  return projectId && isValidProjectId(projectId) ? projectId : null
}

function requestOpenProject(projectId) {
  if (!projectId) return
  pendingOpenProjectId = projectId
  if (mainWindow && !mainWindow.webContents.isLoading()) mainWindow.webContents.send('projects:open-request')
}

function resolveProjectsRoot(job) {
  if (job?.projectsRoot) return job.projectsRoot
  if (process.env.EASYEDITOR_PROJECTS_DIR) return path.resolve(process.env.EASYEDITOR_PROJECTS_DIR)
  return path.join(app.getPath('documents'), 'EasyEditor', 'Projects')
}

function hardenWebContents(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url)
    return { action: 'deny' }
  })
  const blockForeignNavigation = (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    openExternalSafely(url)
  }
  contents.on('will-navigate', blockForeignNavigation)
  contents.on('will-redirect', blockForeignNavigation)
  contents.on('will-attach-webview', event => event.preventDefault())
  contents.on('will-prevent-unload', (event) => {
    if (IS_AGENT_RENDER) {
      event.preventDefault()
      return
    }
    const owner = BrowserWindow.fromWebContents(contents)
    const choice = dialog.showMessageBoxSync(owner, {
      type: 'warning',
      buttons: ['Close Anyway', 'Stay'],
      defaultId: 1,
      cancelId: 1,
      title: 'Unsaved Changes',
      message: 'Some changes have not been saved yet.',
      detail: 'Close EasyEditor anyway? Unsaved changes may be lost.'
    })
    if (choice === 0) event.preventDefault()
  })
}

function configureSession() {
  const defaultSession = session.defaultSession
  defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)))
  defaultSession.setPermissionCheckHandler((_contents, permission) => ALLOWED_PERMISSIONS.has(permission))
  defaultSession.protocol.handle(APP_SCHEME, handleAppProtocol)
  if (IS_AGENT_RENDER) defaultSession.on('will-download', event => event.preventDefault())
}

async function startDevServer() {
  const { createServer } = await import('vite')
  const server = await createServer({ root: ROOT_DIR, configFile: path.join(ROOT_DIR, 'vite.config.js') })
  await server.listen()
  const url = server.resolvedUrls?.local?.[0]
  if (!url) {
    await server.close()
    throw new Error('Vite dev server did not report a local URL')
  }
  return { server, url }
}

function createMainWindow(windowUrl) {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1024,
    minHeight: 640,
    title: 'EasyEditor',
    icon: path.join(DIST_DIR, 'icon.png'),
    backgroundColor: '#1e1e1e',
    show: false,
    webPreferences: {
      backgroundThrottling: !IS_AGENT_RENDER,
      preload: path.join(ELECTRON_DIR, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })
  if (!IS_AGENT_RENDER) mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => { mainWindow = null })
  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingOpenProjectId) mainWindow?.webContents.send('projects:open-request')
  })
  mainWindow.loadURL(windowUrl)
  if (IS_DEV_MODE) mainWindow.webContents.openDevTools({ mode: 'detach' })
}

function focusMainWindow() {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
}

function sendToMainWindow(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
}

async function startAgentRender() {
  const job = await loadAgentRenderJob(AGENT_RENDER_JOB_PATH)
  projectStore = createProjectStore(resolveProjectsRoot(job))
  const renderSession = createAgentRenderSession(job, {
    onFinish: (result) => app.exit(result.ok ? 0 : 1)
  })
  Menu.setApplicationMenu(null)
  configureSession()
  registerProjectIpc()
  registerAgentRenderIpc(handleTrusted, renderSession)
  createMainWindow(`${appBaseUrl}?${AGENT_RENDER_QUERY}`)
  mainWindow.webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') process.stderr.write(`[render:${event.level}] ${event.message}\n`)
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => renderSession.fail(`Renderer stopped: ${details.reason}`))
  mainWindow.webContents.on('did-fail-load', (_event, _code, description) => renderSession.fail(`Could not load the editor: ${description}`))
}

async function startApp() {
  projectStore = createProjectStore(resolveProjectsRoot(null))
  projectWatcher = createProjectWatcher({
    getProjectDir: (projectId) => projectStore.getProjectLocation(projectId),
    onExternalChange: (projectId) => sendToMainWindow('projects:external-change', projectId)
  })
  if (IS_DEV_MODE) {
    const dev = await startDevServer()
    devServer = dev.server
    appBaseUrl = dev.url
  }
  Menu.setApplicationMenu(null)
  configureSession()
  registerProjectIpc()
  youtubeJobs = registerYoutubeIpc({
    handleTrusted,
    tempRoot: path.join(app.getPath('temp'), 'easyeditor-youtube'),
    getDownloadsDir: () => app.getPath('downloads'),
    showSaveDialog: (sender, options) => dialog.showSaveDialog(BrowserWindow.fromWebContents(sender), options)
  })
  pendingOpenProjectId = readOpenProjectArg(process.argv)
  createMainWindow(appBaseUrl)
}

function reportStartupFailure(err) {
  console.error('EasyEditor failed to start:', err)
  app.exit(1)
}

app.on('web-contents-created', (_event, contents) => hardenWebContents(contents))

if (IS_AGENT_RENDER) {
  app.setPath('userData', path.join(app.getPath('temp'), `easyeditor-agent-render-${process.pid}`))
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(startAgentRender).catch(reportStartupFailure)
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    focusMainWindow()
    requestOpenProject(readOpenProjectArg(argv))
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    projectWatcher?.stop()
    youtubeJobs?.cancelAll()
    if (devServer) devServer.close()
  })
  app.whenReady().then(startApp).catch(reportStartupFailure)
}
