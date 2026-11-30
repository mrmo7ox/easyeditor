import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  AUDIO_BITRATES,
  AUDIO_FORMATS,
  VIDEO_FORMATS,
  VIDEO_HEIGHTS,
  YoutubeError,
  buildYoutubeFileName,
  downloadYoutube,
  getToolStatus,
  probeYoutube
} from '../server/youtube.js'

const JOB_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const MIME_BY_EXTENSION = {
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', opus: 'audio/ogg'
}

const optionalSeconds = (value, label) => {
  if (value === undefined || value === null) return undefined
  if (!Number.isFinite(value) || value < 0) throw new YoutubeError(`${label} must be a positive number of seconds.`)
  return value
}

function parseDownloadRequest(request) {
  if (!request || typeof request !== 'object') throw new YoutubeError('Invalid download request.')
  const mode = request.mode === 'audio' ? 'audio' : 'video'
  const formats = mode === 'audio' ? AUDIO_FORMATS : VIDEO_FORMATS
  if (!formats.includes(request.format)) throw new YoutubeError(`Format must be one of: ${formats.join(', ')}`)
  const qualities = mode === 'audio' ? AUDIO_BITRATES : VIDEO_HEIGHTS
  const quality = qualities.includes(request.quality) ? request.quality : null
  return {
    url: String(request.url || ''),
    title: typeof request.title === 'string' ? request.title.slice(0, 200) : '',
    mode,
    format: request.format,
    quality,
    start: optionalSeconds(request.start, 'Clip start'),
    end: optionalSeconds(request.end, 'Clip end'),
    addToProject: request.addToProject !== false,
    saveToDisk: request.saveToDisk === true
  }
}

const toUserError = (err) => err instanceof YoutubeError ? err.message : 'The YouTube download failed unexpectedly.'

export function registerYoutubeIpc({ handleTrusted, tempRoot, getDownloadsDir, showSaveDialog }) {
  const activeJobs = new Map()

  const saveCopy = async (sender, filePath, suggestedName) => {
    const { canceled, filePath: targetPath } = await showSaveDialog(sender, {
      title: 'Save YouTube download',
      defaultPath: path.join(getDownloadsDir(), suggestedName)
    })
    if (canceled || !targetPath) return null
    await fs.copyFile(filePath, targetPath)
    return targetPath
  }

  handleTrusted('youtube:status', () => getToolStatus())

  handleTrusted('youtube:probe', async (url) => {
    try {
      return { ok: true, info: await probeYoutube(url) }
    } catch (err) {
      return { ok: false, error: toUserError(err) }
    }
  })

  handleTrusted('youtube:download', async (jobId, rawRequest, event) => {
    if (typeof jobId !== 'string' || !JOB_ID_PATTERN.test(jobId)) return { ok: false, error: 'Invalid job id.' }
    if (activeJobs.has(jobId)) return { ok: false, error: 'That download is already running.' }
    const controller = new AbortController()
    activeJobs.set(jobId, controller)
    const outputDir = path.join(tempRoot, randomUUID())
    const sender = event.sender
    try {
      const request = parseDownloadRequest(rawRequest)
      const result = await downloadYoutube({ ...request, outputDir }, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (!sender.isDestroyed()) sender.send('youtube:progress', { jobId, ...progress })
        }
      })
      const fileName = buildYoutubeFileName(request.title, { mode: request.mode, format: result.extension, range: result.range })
      const savedPath = request.saveToDisk ? await saveCopy(sender, result.filePath, fileName) : null
      const data = request.addToProject ? await fs.readFile(result.filePath) : null
      return { ok: true, fileName, mime: MIME_BY_EXTENSION[result.extension] || '', size: result.size, savedPath, data }
    } catch (err) {
      return { ok: false, error: toUserError(err), cancelled: controller.signal.aborted }
    } finally {
      activeJobs.delete(jobId)
      await fs.rm(outputDir, { recursive: true, force: true })
    }
  })

  handleTrusted('youtube:cancel', (jobId) => {
    activeJobs.get(jobId)?.abort()
  })

  return {
    cancelAll() {
      activeJobs.forEach(controller => controller.abort())
    }
  }
}
