import { createProjectStore, isValidProjectId } from '../../electron/projectStore.js'
import { generateId } from '../../src/utils.js'
import { isPlainObject } from '../../src/store/projectData.js'
import { invalid, notFound } from './errors.js'

export const AGENT_WRITER = 'agent-api'

export function emptyProjectData() {
  return { assets: [], openCompositions: [], activeCompositionId: null, workArea: [0, 10], renderQueue: [] }
}

function normalizeProjectData(data) {
  const base = emptyProjectData()
  const normalized = isPlainObject(data) ? data : {}
  if (!Array.isArray(normalized.assets)) normalized.assets = base.assets
  if (!Array.isArray(normalized.openCompositions)) normalized.openCompositions = base.openCompositions
  if (normalized.activeCompositionId === undefined) normalized.activeCompositionId = null
  if (!Array.isArray(normalized.renderQueue)) normalized.renderQueue = base.renderQueue
  if (!Array.isArray(normalized.workArea)) normalized.workArea = base.workArea
  return normalized
}

function assertProjectId(projectId) {
  if (!isValidProjectId(projectId)) throw invalid('projectId must contain only letters, digits, "_" or "-" (max 80 characters)')
  return projectId
}

export function createRepository(rootDir) {
  const store = createProjectStore(rootDir)
  const locks = new Map()

  const withLock = (projectId, task) => {
    const previous = locks.get(projectId) || Promise.resolve()
    const result = previous.then(task)
    const tail = result.catch(() => undefined)
    locks.set(projectId, tail)
    tail.then(() => {
      if (locks.get(projectId) === tail) locks.delete(projectId)
    })
    return result
  }

  const readProject = async (projectId) => {
    const json = await store.loadProject(assertProjectId(projectId))
    if (!json) throw notFound('Project', projectId)
    const project = JSON.parse(json)
    project.id = projectId
    project.key = projectId
    project.data = normalizeProjectData(project.data)
    return project
  }

  const writeProject = async (project) => {
    project.lastModified = Date.now()
    project.lastWriter = AGENT_WRITER
    await store.saveProject(project.id, JSON.stringify(project))
    return project
  }

  return {
    rootDir,

    list: () => store.listProjects(),

    location: (projectId) => store.getProjectLocation(assertProjectId(projectId)),

    mediaPath: (projectId, mediaFile) => `${store.getProjectLocation(assertProjectId(projectId))}/media/${mediaFile}`,

    read: (projectId) => withLock(projectId, () => readProject(projectId)),

    create(name, populate) {
      const projectId = generateId('proj_')
      return withLock(projectId, async () => {
        const project = { id: projectId, key: projectId, name, data: emptyProjectData() }
        const result = populate ? await populate(project) : undefined
        await writeProject(project)
        return { project, result }
      })
    },

    mutate(projectId, mutator) {
      assertProjectId(projectId)
      return withLock(projectId, async () => {
        const project = await readProject(projectId)
        const context = {
          importMediaFile: (mediaFile, sourcePath) => store.importMediaFile(projectId, mediaFile, sourcePath)
        }
        const result = await mutator(project, context)
        await writeProject(project)
        return result
      })
    },

    delete(projectId) {
      assertProjectId(projectId)
      return withLock(projectId, async () => {
        await readProject(projectId)
        await store.deleteProject(projectId)
      })
    }
  }
}
