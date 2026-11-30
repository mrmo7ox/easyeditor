import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const APP_FOLDER = 'EasyEditor'

function readWindowsDocumentsDir() {
  try {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Environment]::GetFolderPath("MyDocuments")'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000
    })
    return output.trim() || null
  } catch {
    return null
  }
}

function resolveDocumentsDir() {
  if (process.platform === 'win32') {
    const documents = readWindowsDocumentsDir()
    if (documents) return documents
  }
  return path.join(os.homedir(), 'Documents')
}

export function resolveProjectsRoot() {
  if (process.env.EASYEDITOR_PROJECTS_DIR) return path.resolve(process.env.EASYEDITOR_PROJECTS_DIR)
  return path.join(resolveDocumentsDir(), APP_FOLDER, 'Projects')
}

export function resolveConfigDir() {
  if (process.env.EASYEDITOR_API_CONFIG_DIR) return path.resolve(process.env.EASYEDITOR_API_CONFIG_DIR)
  const base = process.platform === 'win32'
    ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
    : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'))
  return path.join(base, APP_FOLDER, 'agent-api')
}
