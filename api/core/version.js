import { readFileSync } from 'node:fs'
import path from 'node:path'
import { REPO_ROOT } from './paths.js'

export function readPackageVersion() {
  try {
    return JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}
