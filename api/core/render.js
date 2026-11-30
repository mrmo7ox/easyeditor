import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { ApiError, invalid } from './errors.js'
import { REPO_ROOT } from './paths.js'

const require = createRequire(import.meta.url)
const DIST_INDEX = path.join(REPO_ROOT, 'dist', 'index.html')
const FRAME_TIMEOUT_MS = 3 * 60 * 1000
const VIDEO_TIMEOUT_MS = 60 * 60 * 1000
const PROCESS_GRACE_MS = 30 * 1000

function resolveElectronBinary() {
  if (process.env.EASYEDITOR_ELECTRON) return process.env.EASYEDITOR_ELECTRON
  const binary = require('electron')
  if (typeof binary !== 'string') throw new ApiError('render_unavailable', 'The electron package is not installed. Run npm install.', 500)
  return binary
}

async function assertBuiltApp() {
  try {
    await fs.access(DIST_INDEX)
  } catch {
    throw new ApiError('render_unavailable', 'The editor has not been built yet. Run "npm run build" in the EasyEditor folder, then try again.', 503)
  }
}

export async function prepareOutputPath(outputPath, allowedExtensions, overwrite) {
  if (!path.isAbsolute(outputPath)) throw invalid('outputPath must be an absolute path')
  const resolved = path.resolve(outputPath)
  const extension = path.extname(resolved).slice(1).toLowerCase()
  if (!allowedExtensions.includes(extension)) throw invalid(`outputPath must end with .${allowedExtensions.join(' or .')}`)
  try {
    const stat = await fs.stat(resolved)
    if (stat.isDirectory()) throw invalid('outputPath points to a directory')
    if (!overwrite) throw invalid(`${resolved} already exists. Pass overwrite: true to replace it.`)
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err
  }
  await fs.mkdir(path.dirname(resolved), { recursive: true })
  return resolved
}

function childEnvironment() {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

function waitForExit(child, timeoutMs, onProgress) {
  return new Promise((resolve) => {
    let stderr = ''
    const timer = setTimeout(() => child.kill(), timeoutMs + PROCESS_GRACE_MS)
    child.stdout.on('data', (chunk) => {
      chunk.toString('utf8').split(/\r?\n/).forEach(line => {
        const match = line.match(/^PROGRESS (\d+)$/)
        if (match) onProgress?.(Number(match[1]))
      })
    })
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 64 * 1024) stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, stderr: err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stderr })
    })
  })
}

export async function runRenderJob(job, { onProgress } = {}) {
  await assertBuiltApp()
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'easyeditor-render-'))
  const jobPath = path.join(workDir, 'job.json')
  const resultPath = path.join(workDir, 'result.json')
  const timeoutMs = job.kind === 'frame' ? FRAME_TIMEOUT_MS : VIDEO_TIMEOUT_MS
  try {
    await fs.writeFile(jobPath, JSON.stringify({ ...job, resultPath, timeoutMs }))
    const child = spawn(resolveElectronBinary(), [REPO_ROOT, '--agent-render', jobPath], {
      cwd: REPO_ROOT,
      env: childEnvironment(),
      windowsHide: true,
      shell: false
    })
    const exit = await waitForExit(child, timeoutMs, onProgress)
    let result
    try {
      result = JSON.parse(await fs.readFile(resultPath, 'utf8'))
    } catch {
      const detail = exit.stderr.split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(0, 500)
      throw new ApiError('render_failed', `The render process exited (code ${exit.code}) without a result.${detail ? ' ' + detail : ''}`, 500)
    }
    if (!result.ok) throw new ApiError('render_failed', result.error || 'Render failed', 500)
    return result
  } finally {
    await fs.rm(workDir, { recursive: true, force: true })
  }
}
