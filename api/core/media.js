import { promises as fs } from 'node:fs'
import path from 'node:path'
import { Input, FilePathSource, ALL_FORMATS } from 'mediabunny'
import { generateId } from '../../src/utils.js'
import { invalid } from './errors.js'

const MAX_MEDIA_BYTES = 4 * 1024 * 1024 * 1024
const IMAGE_HEADER_BYTES = 256 * 1024

const MEDIA_TYPES = {
  mp4: { type: 'video', mime: 'video/mp4' },
  m4v: { type: 'video', mime: 'video/mp4' },
  webm: { type: 'video', mime: 'video/webm' },
  mov: { type: 'video', mime: 'video/quicktime' },
  mp3: { type: 'audio', mime: 'audio/mpeg' },
  wav: { type: 'audio', mime: 'audio/wav' },
  ogg: { type: 'audio', mime: 'audio/ogg' },
  opus: { type: 'audio', mime: 'audio/ogg' },
  m4a: { type: 'audio', mime: 'audio/mp4' },
  aac: { type: 'audio', mime: 'audio/aac' },
  flac: { type: 'audio', mime: 'audio/flac' },
  png: { type: 'image', mime: 'image/png' },
  jpg: { type: 'image', mime: 'image/jpeg' },
  jpeg: { type: 'image', mime: 'image/jpeg' },
  gif: { type: 'image', mime: 'image/gif' },
  webp: { type: 'image', mime: 'image/webp' },
  svg: { type: 'image', mime: 'image/svg+xml' }
}

export const SUPPORTED_MEDIA_EXTENSIONS = Object.keys(MEDIA_TYPES)

function readPngSize(buf) {
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

function readGifSize(buf) {
  if (buf.length < 10 || buf.toString('ascii', 0, 3) !== 'GIF') return null
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
}

const JPEG_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

function readJpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let offset = 2
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) return null
    const marker = buf[offset + 1]
    const length = buf.readUInt16BE(offset + 2)
    if (JPEG_SOF_MARKERS.has(marker)) return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5) }
    offset += 2 + length
  }
  return null
}

function readWebpSize(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 }
  return null
}

function readSvgSize(buf) {
  const text = buf.toString('utf8')
  const tag = text.match(/<svg\b[^>]*>/i)?.[0]
  if (!tag) return null
  const attr = (name) => Number.parseFloat(tag.match(new RegExp(`\\s${name}="([\\d.]+)`, 'i'))?.[1])
  const width = attr('width')
  const height = attr('height')
  if (width > 0 && height > 0) return { width, height }
  const viewBox = tag.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/i)
  return viewBox ? { width: Number(viewBox[1]), height: Number(viewBox[2]) } : null
}

async function probeImage(filePath, extension) {
  const handle = await fs.open(filePath, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(IMAGE_HEADER_BYTES), 0, IMAGE_HEADER_BYTES, 0)
    const head = buffer.subarray(0, bytesRead)
    const size = extension === 'svg'
      ? readSvgSize(head)
      : (readPngSize(head) || readJpegSize(head) || readGifSize(head) || readWebpSize(head))
    if (!size) throw invalid('Could not read the image dimensions. The file may be corrupt or not an image.')
    return { duration: null, width: size.width, height: size.height }
  } finally {
    await handle.close()
  }
}

async function probeTimedMedia(filePath, type) {
  const input = new Input({ source: new FilePathSource(filePath), formats: ALL_FORMATS })
  try {
    const duration = await input.computeDuration()
    if (!(duration > 0)) throw invalid('The media file has no playable duration')
    if (type === 'audio') return { duration, width: null, height: null }
    const videoTrack = await input.getPrimaryVideoTrack()
    if (!videoTrack) throw invalid('The file has no video track. Import it with an audio extension or use an audio file.')
    return { duration, width: videoTrack.displayWidth, height: videoTrack.displayHeight }
  } catch (err) {
    if (err?.code === 'invalid_input') throw err
    throw invalid('Could not read the media file. Supported: ' + SUPPORTED_MEDIA_EXTENSIONS.join(', '))
  } finally {
    input.dispose?.()
  }
}

export async function inspectMediaFile(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw invalid('filePath must be an absolute path')
  const resolved = path.resolve(filePath)
  const extension = path.extname(resolved).slice(1).toLowerCase()
  const media = MEDIA_TYPES[extension]
  if (!media) throw invalid(`Unsupported file type ".${extension}". Supported: ${SUPPORTED_MEDIA_EXTENSIONS.join(', ')}`)
  let stat
  try {
    stat = await fs.stat(resolved)
  } catch {
    throw invalid(`File not found: ${resolved}`)
  }
  if (!stat.isFile()) throw invalid(`Not a regular file: ${resolved}`)
  if (stat.size === 0 || stat.size > MAX_MEDIA_BYTES) throw invalid('Media files must be between 1 byte and 4 GB')
  const probe = media.type === 'image' ? await probeImage(resolved, extension) : await probeTimedMedia(resolved, media.type)
  return { path: resolved, extension, type: media.type, mime: media.mime, size: stat.size, lastModified: stat.mtimeMs, ...probe }
}

export async function importMediaIntoProject(project, context, { filePath, name }) {
  const info = await inspectMediaFile(filePath)
  const assetId = generateId('a_')
  const mediaFile = `${assetId}.${info.extension}`
  const copiedSize = await context.importMediaFile(mediaFile, info.path)
  const displayName = name || path.basename(info.path)
  const asset = {
    id: assetId,
    name: displayName,
    type: info.type,
    duration: info.duration,
    width: info.width,
    height: info.height,
    url: null,
    thumbnailUrl: null,
    file: { mediaFile, name: displayName, type: info.mime, size: copiedSize, lastModified: Math.round(info.lastModified) }
  }
  project.data.assets.push(asset)
  return asset
}
