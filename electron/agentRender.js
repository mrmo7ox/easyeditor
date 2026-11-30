import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

export const AGENT_RENDER_FLAG = '--agent-render'
export const AGENT_RENDER_QUERY = 'agentRender=1'

const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024 * 1024
const OUTPUT_EXTENSIONS = { frame: new Set(['png']), video: new Set(['mp4', 'webm', 'mov']) }

export function readAgentRenderJobPath(argv) {
  const index = argv.indexOf(AGENT_RENDER_FLAG)
  if (index < 0) return null
  const jobPath = argv[index + 1]
  return typeof jobPath === 'string' && path.isAbsolute(jobPath) ? jobPath : null
}

function assertJob(job) {
  if (!job || typeof job !== 'object') throw new Error('Render job is not an object')
  if (job.kind !== 'frame' && job.kind !== 'video') throw new Error('Render job kind must be frame or video')
  if (typeof job.projectId !== 'string' || typeof job.projectsRoot !== 'string' || !path.isAbsolute(job.projectsRoot)) throw new Error('Render job needs projectId and an absolute projectsRoot')
  if (typeof job.outputPath !== 'string' || !path.isAbsolute(job.outputPath)) throw new Error('Render job needs an absolute outputPath')
  const extension = path.extname(job.outputPath).slice(1).toLowerCase()
  if (!OUTPUT_EXTENSIONS[job.kind].has(extension)) throw new Error(`Output extension .${extension} does not match a ${job.kind} render`)
  if (typeof job.resultPath !== 'string' || !path.isAbsolute(job.resultPath)) throw new Error('Render job needs an absolute resultPath')
  return job
}

export async function loadAgentRenderJob(jobPath) {
  return assertJob(JSON.parse(await fs.readFile(jobPath, 'utf8')))
}

export function publicJobView(job) {
  return {
    kind: job.kind,
    projectId: job.projectId,
    compositionId: job.compositionId ?? null,
    time: job.time ?? 0,
    format: job.format ?? null,
    fps: job.fps ?? null,
    resScale: job.resScale ?? 1,
    qualityPreset: job.qualityPreset ?? 'standard',
    bitrate: job.bitrate ?? null,
    exportAlpha: job.exportAlpha === true,
    workArea: Array.isArray(job.workArea) ? job.workArea : null,
    metadata: job.metadata && typeof job.metadata === 'object' ? job.metadata : null
  }
}

async function writeAtomic(targetPath, data) {
  const tempPath = `${targetPath}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tempPath, data)
    await fs.rename(tempPath, targetPath)
  } catch (err) {
    await fs.rm(tempPath, { force: true })
    throw err
  }
}

function toBuffer(data) {
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  throw new Error('Render output must be binary data')
}

function resolveActualOutputPath(job, actualExtension) {
  const requested = path.extname(job.outputPath).slice(1).toLowerCase()
  if (!actualExtension || actualExtension === requested || !OUTPUT_EXTENSIONS[job.kind].has(actualExtension)) return job.outputPath
  return `${job.outputPath.slice(0, -requested.length)}${actualExtension}`
}

export function createAgentRenderSession(job, { onFinish }) {
  let finished = false

  const finish = async (result) => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    try {
      await fs.writeFile(job.resultPath, JSON.stringify(result))
    } finally {
      onFinish(result)
    }
  }

  const timer = setTimeout(() => {
    finish({ ok: false, error: 'Render timed out' })
  }, Number.isFinite(job.timeoutMs) ? job.timeoutMs : DEFAULT_TIMEOUT_MS)

  return {
    job,
    finish,
    async complete(data, meta) {
      const buffer = toBuffer(data)
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_OUTPUT_BYTES) throw new Error('Render output has an invalid size')
      const safeMeta = meta && typeof meta === 'object' ? meta : {}
      const outputPath = resolveActualOutputPath(job, safeMeta.extension)
      await fs.mkdir(path.dirname(outputPath), { recursive: true })
      await writeAtomic(outputPath, buffer)
      await finish({ ok: true, outputPath, bytes: buffer.byteLength, width: safeMeta.width ?? null, height: safeMeta.height ?? null, frames: safeMeta.frames ?? null })
    },
    fail(message) {
      return finish({ ok: false, error: String(message || 'Render failed').slice(0, 2000) })
    },
    progress(value) {
      if (Number.isFinite(value)) process.stdout.write(`PROGRESS ${Math.round(value)}\n`)
    }
  }
}

export function registerAgentRenderIpc(handleTrusted, renderSession) {
  handleTrusted('agent-render:job', () => publicJobView(renderSession.job))
  handleTrusted('agent-render:progress', (value) => renderSession.progress(value))
  handleTrusted('agent-render:complete', (data, meta) => renderSession.complete(data, meta))
  handleTrusted('agent-render:fail', (message) => renderSession.fail(message))
}
