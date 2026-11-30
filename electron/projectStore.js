import { promises as fs } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
const MEDIA_FILE_PATTERN = /^[A-Za-z0-9_-]{1,80}\.[a-z0-9]{1,10}$/
const PROJECT_FILE_NAME = 'project.json'
const MEDIA_DIR_NAME = 'media'
const MAX_PROJECT_JSON_LENGTH = 256 * 1024 * 1024
const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RENAME_ATTEMPTS = 5

export function isValidProjectId(projectId) {
  return typeof projectId === 'string' && PROJECT_ID_PATTERN.test(projectId)
}

export function isValidMediaFileName(fileName) {
  return typeof fileName === 'string' && MEDIA_FILE_PATTERN.test(fileName)
}

function assertProjectId(projectId) {
  if (!isValidProjectId(projectId)) {
    throw new Error('Invalid project id')
  }
  return projectId
}

function assertMediaFileName(fileName) {
  if (!isValidMediaFileName(fileName)) {
    throw new Error('Invalid media file name')
  }
  return fileName
}

function assertMediaSize(size) {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid media size')
  return size
}

function toBuffer(data) {
  if (data instanceof ArrayBuffer) return Buffer.from(data)
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  throw new Error('Invalid media data')
}

function isMissingFileError(err) {
  return err?.code === 'ENOENT' || err?.code === 'ENOTDIR'
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function renameWithRetry(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.rename(from, to)
      return
    } catch (err) {
      if (attempt >= RENAME_ATTEMPTS || !RENAME_RETRY_CODES.has(err?.code)) throw err
      await wait(50 * attempt)
    }
  }
}

async function writeFileAtomic(targetPath, data) {
  const tempPath = `${targetPath}.${randomUUID()}.tmp`
  try {
    await fs.writeFile(tempPath, data)
    await renameWithRetry(tempPath, targetPath)
  } catch (err) {
    await fs.rm(tempPath, { force: true })
    throw err
  }
}

async function statSize(filePath) {
  try {
    const stat = await fs.stat(filePath)
    return stat.isFile() ? stat.size : null
  } catch (err) {
    if (isMissingFileError(err)) return null
    throw err
  }
}

function collectReferencedMedia(project) {
  const assets = Array.isArray(project?.data?.assets) ? project.data.assets : []
  return new Set(assets.map(asset => asset?.file?.mediaFile).filter(name => typeof name === 'string'))
}

function parseProjectJson(json) {
  const project = JSON.parse(json)
  if (!project || typeof project !== 'object' || Array.isArray(project)) throw new Error('Invalid project data')
  return project
}

export function createProjectStore(rootDir) {
  const queues = new Map()

  const runExclusive = (projectId, task) => {
    const previous = queues.get(projectId) || Promise.resolve()
    const result = previous.then(task)
    const tail = result.catch(() => undefined)
    queues.set(projectId, tail)
    tail.then(() => {
      if (queues.get(projectId) === tail) queues.delete(projectId)
    })
    return result
  }

  const projectDir = (projectId) => path.join(rootDir, assertProjectId(projectId))
  const projectFile = (projectId) => path.join(projectDir(projectId), PROJECT_FILE_NAME)
  const mediaDir = (projectId) => path.join(projectDir(projectId), MEDIA_DIR_NAME)
  const mediaFile = (projectId, fileName) => path.join(mediaDir(projectId), assertMediaFileName(fileName))

  const pruneUnreferencedMedia = async (projectId, project) => {
    const referenced = collectReferencedMedia(project)
    let entries
    try {
      entries = await fs.readdir(mediaDir(projectId))
    } catch (err) {
      if (isMissingFileError(err)) return
      throw err
    }
    await Promise.all(entries
      .filter(name => !referenced.has(name))
      .map(name => fs.rm(path.join(mediaDir(projectId), name), { force: true })))
  }

  const readProjectSummary = async (dirName) => {
    try {
      const filePath = path.join(rootDir, dirName, PROJECT_FILE_NAME)
      const [json, stat] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)])
      const project = parseProjectJson(json)
      return {
        id: dirName,
        key: dirName,
        name: typeof project.name === 'string' && project.name ? project.name : 'Untitled Project',
        lastModified: Number.isFinite(project.lastModified) ? project.lastModified : stat.mtimeMs
      }
    } catch {
      return null
    }
  }

  return {
    rootDir,

    getProjectLocation(projectId) {
      return projectDir(projectId)
    },

    async ensureRoot() {
      await fs.mkdir(rootDir, { recursive: true })
      return rootDir
    },

    async listProjects() {
      let entries
      try {
        entries = await fs.readdir(rootDir, { withFileTypes: true })
      } catch (err) {
        if (isMissingFileError(err)) return []
        throw err
      }
      const summaries = await Promise.all(entries
        .filter(entry => entry.isDirectory() && PROJECT_ID_PATTERN.test(entry.name))
        .map(entry => readProjectSummary(entry.name)))
      return summaries.filter(Boolean).sort((a, b) => b.lastModified - a.lastModified)
    },

    loadProject(projectId) {
      assertProjectId(projectId)
      return runExclusive(projectId, async () => {
        let json
        try {
          json = await fs.readFile(projectFile(projectId), 'utf8')
        } catch (err) {
          if (isMissingFileError(err)) return null
          throw err
        }
        await pruneUnreferencedMedia(projectId, parseProjectJson(json))
        return json
      })
    },

    saveProject(projectId, json) {
      assertProjectId(projectId)
      if (typeof json !== 'string' || json.length === 0 || json.length > MAX_PROJECT_JSON_LENGTH) {
        throw new Error('Invalid project data')
      }
      parseProjectJson(json)
      return runExclusive(projectId, async () => {
        await fs.mkdir(mediaDir(projectId), { recursive: true })
        await writeFileAtomic(projectFile(projectId), json)
        return projectDir(projectId)
      })
    },

    hasMedia(projectId, fileName, size) {
      assertMediaSize(size)
      const filePath = mediaFile(projectId, fileName)
      return runExclusive(projectId, async () => (await statSize(filePath)) === size)
    },

    writeMedia(projectId, fileName, data) {
      const filePath = mediaFile(projectId, fileName)
      const buffer = toBuffer(data)
      return runExclusive(projectId, async () => {
        if ((await statSize(filePath)) === buffer.byteLength) return
        await fs.mkdir(mediaDir(projectId), { recursive: true })
        await writeFileAtomic(filePath, buffer)
      })
    },

    importMediaFile(projectId, fileName, sourcePath) {
      const filePath = mediaFile(projectId, fileName)
      return runExclusive(projectId, async () => {
        await fs.mkdir(mediaDir(projectId), { recursive: true })
        const tempPath = `${filePath}.${randomUUID()}.tmp`
        try {
          await fs.copyFile(sourcePath, tempPath)
          await renameWithRetry(tempPath, filePath)
        } catch (err) {
          await fs.rm(tempPath, { force: true })
          throw err
        }
        return (await statSize(filePath)) ?? 0
      })
    },

    readMedia(projectId, fileName) {
      const filePath = mediaFile(projectId, fileName)
      return runExclusive(projectId, async () => {
        try {
          return await fs.readFile(filePath)
        } catch (err) {
          if (isMissingFileError(err)) return null
          throw err
        }
      })
    },

    deleteProject(projectId) {
      const dir = projectDir(projectId)
      return runExclusive(projectId, () => fs.rm(dir, { recursive: true, force: true }))
    }
  }
}
