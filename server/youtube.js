import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export const VIDEO_FORMATS = ['mp4', 'webm']
export const AUDIO_FORMATS = ['mp3', 'm4a', 'wav', 'opus']
export const VIDEO_HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144]
export const AUDIO_BITRATES = [320, 256, 192, 128, 96]

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/
const WATCH_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
const PATH_ID_PREFIXES = ['shorts', 'live', 'embed', 'v']
const MAX_JSON_OUTPUT = 64 * 1024 * 1024
const PROBE_TIMEOUT_MS = 60 * 1000
const DOWNLOAD_TIMEOUT_MS = 2 * 60 * 60 * 1000
const PROGRESS_PREFIX = 'EEPROGRESS'

export class YoutubeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'YoutubeError'
  }
}

function extractVideoId(url) {
  const host = url.hostname.toLowerCase()
  if (SHORT_HOSTS.has(host)) return url.pathname.split('/')[1] || null
  if (!WATCH_HOSTS.has(host)) return null
  if (url.pathname === '/watch') return url.searchParams.get('v')
  const [, prefix, id] = url.pathname.split('/')
  return PATH_ID_PREFIXES.includes(prefix) ? id : null
}

export function normalizeYoutubeUrl(raw) {
  let url
  try {
    url = new URL(String(raw ?? '').trim())
  } catch {
    throw new YoutubeError('Enter a valid YouTube link.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new YoutubeError('Only http(s) YouTube links are supported.')
  const videoId = extractVideoId(url)
  if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) throw new YoutubeError('Only single YouTube video links are supported (youtube.com/watch, youtu.be, /shorts/).')
  return { videoId, url: `https://www.youtube.com/watch?v=${videoId}` }
}

const TOOLS = {
  ytDlp: {
    command: () => process.env.EASYEDITOR_YTDLP || 'yt-dlp',
    label: 'yt-dlp',
    missing: 'yt-dlp was not found. Install it (for example: winget install yt-dlp.yt-dlp) or set EASYEDITOR_YTDLP to its full path.'
  },
  ffmpeg: {
    command: () => process.env.EASYEDITOR_FFMPEG || 'ffmpeg',
    label: 'ffmpeg',
    missing: 'ffmpeg was not found. Install it (for example: winget install Gyan.FFmpeg) or set EASYEDITOR_FFMPEG to its full path.'
  }
}

const ytDlpFfmpegArgs = () => process.env.EASYEDITOR_FFMPEG ? ['--ffmpeg-location', process.env.EASYEDITOR_FFMPEG] : []

function lastErrorLine(stderr, label) {
  const lines = stderr.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const errorLine = [...lines].reverse().find(line => line.startsWith('ERROR:'))
  const message = (errorLine || lines[lines.length - 1] || `${label} failed`).replace(/^ERROR:\s*/, '').slice(0, 500)
  return /HTTP Error 403|Sign in to confirm|nsig extraction failed/i.test(message)
    ? `${message} YouTube is refusing this yt-dlp version. Update it with "yt-dlp -U" or "pip install -U yt-dlp" and try again.`
    : message
}

export async function getToolStatus() {
  const check = async (tool, args) => {
    try {
      const { stdout } = await runTool(tool, args, { timeoutMs: 20000 })
      return { available: true, version: stdout.split(/\r?\n/)[0].trim().slice(0, 120) }
    } catch (err) {
      return { available: false, error: err.message }
    }
  }
  const [ytDlp, ffmpeg] = await Promise.all([check(TOOLS.ytDlp, ['--version']), check(TOOLS.ffmpeg, ['-hide_banner', '-version'])])
  return { ytDlp, ffmpeg }
}

function runTool(tool, args, { onLine, signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(tool.command(), args, { windowsHide: true, shell: false })
    } catch {
      reject(new YoutubeError(`${tool.label} could not be started.`))
      return
    }
    let stdout = ''
    let stderr = ''
    let buffered = ''
    let settled = false
    const finish = (fn) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      fn()
    }
    const abort = () => {
      child.kill()
      finish(() => reject(new YoutubeError('Download cancelled.')))
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(() => reject(new YoutubeError(`${tool.label} timed out.`)))
    }, timeoutMs)
    if (signal?.aborted) {
      abort()
      return
    }
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8')
      if (stdout.length < MAX_JSON_OUTPUT) stdout += text
      if (!onLine) return
      buffered += text
      const lines = buffered.split(/\r?\n/)
      buffered = lines.pop()
      lines.forEach(onLine)
    })
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 256 * 1024) stderr += chunk.toString('utf8')
    })
    child.on('error', (err) => finish(() => reject(new YoutubeError(err?.code === 'ENOENT' ? tool.missing : `${tool.label} could not be started.`))))
    child.on('close', (code) => finish(() => {
      if (code === 0) resolve({ stdout, stderr })
      else reject(new YoutubeError(lastErrorLine(stderr, tool.label)))
    }))
  })
}

export async function probeYoutube(rawUrl, { signal } = {}) {
  const { url, videoId } = normalizeYoutubeUrl(rawUrl)
  const { stdout } = await runTool(TOOLS.ytDlp, ['-J', '--no-playlist', '--no-warnings', '--', url], { signal, timeoutMs: PROBE_TIMEOUT_MS })
  let info
  try {
    info = JSON.parse(stdout)
  } catch {
    throw new YoutubeError('yt-dlp returned unreadable video information.')
  }
  if (info.is_live || info.live_status === 'is_live') throw new YoutubeError('Live streams cannot be clipped. Try again after the stream ends.')
  const formats = Array.isArray(info.formats) ? info.formats : []
  const heights = [...new Set(formats
    .filter(f => f.vcodec && f.vcodec !== 'none' && Number.isFinite(f.height))
    .map(f => f.height))]
    .sort((a, b) => b - a)
  return {
    videoId,
    url,
    title: typeof info.title === 'string' ? info.title : videoId,
    uploader: typeof info.uploader === 'string' ? info.uploader : null,
    duration: Number.isFinite(info.duration) ? info.duration : null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    heights,
    videoQualities: VIDEO_HEIGHTS.filter(h => h <= (heights[0] ?? 0)),
    hasAudio: formats.some(f => f.acodec && f.acodec !== 'none')
  }
}

function assertRange(start, end) {
  if (start === undefined && end === undefined) return null
  const from = start ?? 0
  if (!Number.isFinite(from) || from < 0) throw new YoutubeError('Clip start must be 0 or more seconds.')
  if (end !== undefined && (!Number.isFinite(end) || end <= from)) throw new YoutubeError('Clip end must be after the clip start.')
  return { from, to: end }
}

const AUDIO_CODEC_ARGS = {
  mp3: (bitrate) => ['-c:a', 'libmp3lame', '-b:a', `${bitrate}k`],
  m4a: (bitrate) => ['-c:a', 'aac', '-b:a', `${bitrate}k`],
  opus: (bitrate) => ['-c:a', 'libopus', '-b:a', `${bitrate}k`],
  wav: () => ['-c:a', 'pcm_s16le']
}

function videoSelectionArgs({ format, quality }) {
  if (!VIDEO_FORMATS.includes(format)) throw new YoutubeError(`Video format must be one of: ${VIDEO_FORMATS.join(', ')}`)
  const resolution = VIDEO_HEIGHTS.includes(quality) ? `res:${quality},` : ''
  const codecs = format === 'webm' ? 'vcodec:vp9,acodec:opus' : 'vcodec:h264,acodec:aac'
  return ['-f', 'bv*+ba/b', '-S', `${resolution}${codecs}`, '--merge-output-format', format]
}

function audioConvertArgs({ sourcePath, targetPath, format, quality, range }) {
  if (!AUDIO_FORMATS.includes(format)) throw new YoutubeError(`Audio format must be one of: ${AUDIO_FORMATS.join(', ')}`)
  const bitrate = AUDIO_BITRATES.includes(quality) ? quality : AUDIO_BITRATES[0]
  const seek = range ? ['-ss', String(range.from)] : []
  const length = range?.to !== undefined ? ['-t', String(range.to - range.from)] : []
  return ['-hide_banner', '-loglevel', 'error', '-y', ...seek, '-i', sourcePath, ...length, '-vn', ...AUDIO_CODEC_ARGS[format](bitrate), targetPath]
}

function parseProgress(line) {
  if (!line.startsWith(PROGRESS_PREFIX)) {
    if (/^\[(Merger|ExtractAudio|VideoConvertor|FixupM3u8|ModifyChapters)\]/.test(line)) return { phase: 'processing' }
    return null
  }
  const percent = Number.parseFloat(line.slice(PROGRESS_PREFIX.length).trim())
  return Number.isFinite(percent) ? { phase: 'downloading', percent: Math.min(100, Math.max(0, percent)) } : { phase: 'downloading' }
}

async function findDownloadedFile(outputDir) {
  const entries = await fs.readdir(outputDir)
  const finished = entries.filter(name => !/\.(part|ytdl|temp|tmp)$/i.test(name) && !name.includes('.part-'))
  if (finished.length === 0) throw new YoutubeError('yt-dlp finished but no output file was produced.')
  const stats = await Promise.all(finished.map(async name => ({ name, stat: await fs.stat(path.join(outputDir, name)) })))
  const largest = stats.filter(entry => entry.stat.isFile()).sort((a, b) => b.stat.size - a.stat.size)[0]
  if (!largest) throw new YoutubeError('yt-dlp finished but no output file was produced.')
  return { filePath: path.join(outputDir, largest.name), size: largest.stat.size, extension: path.extname(largest.name).slice(1).toLowerCase() }
}

function ytDlpDownloadArgs({ outputDir, videoId, url, selection, range }) {
  const args = [
    '--no-playlist', '--no-warnings', '--newline', '--no-mtime', '--no-part', '--restrict-filenames',
    '--progress-template', `download:${PROGRESS_PREFIX} %(progress._percent_str)s`,
    '-o', path.join(outputDir, `${videoId}.%(ext)s`),
    ...ytDlpFfmpegArgs(),
    ...selection
  ]
  if (range) args.push('--download-sections', `*${range.from}-${range.to ?? 'inf'}`, '--force-keyframes-at-cuts')
  args.push('--', url)
  return args
}

function runDownload(args, { signal, onProgress }) {
  return runTool(TOOLS.ytDlp, args, {
    signal,
    timeoutMs: DOWNLOAD_TIMEOUT_MS,
    onLine: (line) => {
      const progress = parseProgress(line.trim())
      if (progress) onProgress?.(progress)
    }
  })
}

async function downloadAudio({ url, videoId, outputDir, format, quality, range }, { signal, onProgress }) {
  const sourceDir = path.join(outputDir, 'source')
  await fs.mkdir(sourceDir, { recursive: true })
  try {
    await runDownload(ytDlpDownloadArgs({ outputDir: sourceDir, videoId, url, selection: ['-f', 'ba/b'], range: null }), { signal, onProgress })
    const source = await findDownloadedFile(sourceDir)
    onProgress?.({ phase: 'processing' })
    const targetPath = path.join(outputDir, `${videoId}.${format}`)
    await runTool(TOOLS.ffmpeg, audioConvertArgs({ sourcePath: source.filePath, targetPath, format, quality, range }), { signal, timeoutMs: DOWNLOAD_TIMEOUT_MS })
  } finally {
    await fs.rm(sourceDir, { recursive: true, force: true })
  }
}

export async function downloadYoutube(options, { onProgress, signal } = {}) {
  const { url, videoId } = normalizeYoutubeUrl(options.url)
  const mode = options.mode === 'audio' ? 'audio' : 'video'
  const range = assertRange(options.start, options.end)
  const outputDir = options.outputDir
  if (typeof outputDir !== 'string' || !path.isAbsolute(outputDir)) throw new YoutubeError('An absolute output directory is required.')
  await fs.mkdir(outputDir, { recursive: true })

  onProgress?.({ phase: 'starting' })
  if (mode === 'audio') {
    await downloadAudio({ url, videoId, outputDir, format: options.format, quality: options.quality, range }, { signal, onProgress })
  } else {
    const selection = videoSelectionArgs({ format: options.format, quality: options.quality })
    await runDownload(ytDlpDownloadArgs({ outputDir, videoId, url, selection, range }), { signal, onProgress })
  }
  onProgress?.({ phase: 'done', percent: 100 })
  return { ...(await findDownloadedFile(outputDir)), videoId, mode, range }
}

export function buildYoutubeFileName(title, { mode, format, range }) {
  const safeTitle = String(title || 'youtube').replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'youtube'
  const clipPart = range ? `_${Math.round(range.from)}-${range.to !== undefined ? Math.round(range.to) : 'end'}s` : ''
  return `${safeTitle}${clipPart}${mode === 'audio' ? '_audio' : ''}.${format}`
}
