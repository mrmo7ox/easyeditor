import { promises as fs, watch } from 'node:fs'
import path from 'node:path'

const EXTERNAL_WRITER = 'agent-api'
const DEBOUNCE_MS = 200

export function createProjectWatcher({ getProjectDir, onExternalChange }) {
  let watcher = null
  let watchedProjectId = null
  let lastSeenModified = null
  let debounceTimer = null

  const readHeader = async (projectId) => {
    try {
      const json = await fs.readFile(path.join(getProjectDir(projectId), 'project.json'), 'utf8')
      const project = JSON.parse(json)
      return { lastWriter: project.lastWriter, lastModified: project.lastModified }
    } catch {
      return null
    }
  }

  const check = async () => {
    const projectId = watchedProjectId
    if (!projectId) return
    const header = await readHeader(projectId)
    if (!header || projectId !== watchedProjectId) return
    if (header.lastWriter !== EXTERNAL_WRITER || header.lastModified === lastSeenModified) return
    lastSeenModified = header.lastModified
    onExternalChange(projectId)
  }

  const stop = () => {
    clearTimeout(debounceTimer)
    if (watcher) watcher.close()
    watcher = null
    watchedProjectId = null
  }

  return {
    async watchProject(projectId) {
      stop()
      if (!projectId) return
      const dir = getProjectDir(projectId)
      await fs.mkdir(dir, { recursive: true })
      watchedProjectId = projectId
      lastSeenModified = (await readHeader(projectId))?.lastModified ?? null
      watcher = watch(dir, (_event, fileName) => {
        if (fileName && fileName !== 'project.json') return
        clearTimeout(debounceTimer)
        debounceTimer = setTimeout(check, DEBOUNCE_MS)
      })
      watcher.on('error', stop)
    },
    stop
  }
}
