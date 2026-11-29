const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('easyEditorDesktop', Object.freeze({
  listProjects: () => ipcRenderer.invoke('projects:list'),
  loadProject: (projectId) => ipcRenderer.invoke('projects:load', projectId),
  saveProject: (projectId, json) => ipcRenderer.invoke('projects:save', projectId, json),
  deleteProject: (projectId) => ipcRenderer.invoke('projects:delete', projectId),
  hasMedia: (projectId, fileName, size) => ipcRenderer.invoke('projects:has-media', projectId, fileName, size),
  writeMedia: (projectId, fileName, data) => ipcRenderer.invoke('projects:write-media', projectId, fileName, data),
  readMedia: (projectId, fileName) => ipcRenderer.invoke('projects:read-media', projectId, fileName),
  getProjectLocation: (projectId) => ipcRenderer.invoke('projects:location', projectId),
  openProjectsFolder: () => ipcRenderer.invoke('projects:open-folder')
}))
