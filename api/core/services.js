import path from 'node:path'
import { resolveProjectsRoot } from './paths.js'
import { createRepository } from './repository.js'

export function createServices() {
  const projectsRoot = resolveProjectsRoot()
  return {
    repo: createRepository(projectsRoot),
    renderOutputDir: path.join(path.dirname(projectsRoot), 'Renders')
  }
}
