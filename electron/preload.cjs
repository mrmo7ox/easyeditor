const { contextBridge, ipcRenderer } = require('electron')

const subscribe = (channel, callback) => {
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('easyEditorDesktop', Object.freeze({
  listProjects: () => ipcRenderer.invoke('projects:list'),
  loadProject: (projectId) => ipcRenderer.invoke('projects:load', projectId),
  saveProject: (projectId, json) => ipcRenderer.invoke('projects:save', projectId, json),
  deleteProject: (projectId) => ipcRenderer.invoke('projects:delete', projectId),
  hasMedia: (projectId, fileName, size) => ipcRenderer.invoke('projects:has-media', projectId, fileName, size),
  writeMedia: (projectId, fileName, data) => ipcRenderer.invoke('projects:write-media', projectId, fileName, data),
  readMedia: (projectId, fileName) => ipcRenderer.invoke('projects:read-media', projectId, fileName),
  getProjectLocation: (projectId) => ipcRenderer.invoke('projects:location', projectId),
  openProjectsFolder: () => ipcRenderer.invoke('projects:open-folder'),
  watchProject: (projectId) => ipcRenderer.invoke('projects:watch', projectId),
  onExternalProjectChange: (callback) => subscribe('projects:external-change', callback),
  takeOpenProjectRequest: () => ipcRenderer.invoke('projects:take-open-request'),
  onOpenProjectRequest: (callback) => subscribe('projects:open-request', callback),
  youtube: Object.freeze({
    status: () => ipcRenderer.invoke('youtube:status'),
    probe: (url) => ipcRenderer.invoke('youtube:probe', url),
    download: (jobId, request) => ipcRenderer.invoke('youtube:download', jobId, request),
    cancel: (jobId) => ipcRenderer.invoke('youtube:cancel', jobId),
    onProgress: (callback) => subscribe('youtube:progress', callback)
  }),
  agentRender: Object.freeze({
    getJob: () => ipcRenderer.invoke('agent-render:job'),
    progress: (value) => ipcRenderer.invoke('agent-render:progress', value),
    complete: (data, meta) => ipcRenderer.invoke('agent-render:complete', data, meta),
    fail: (message) => ipcRenderer.invoke('agent-render:fail', message)
  })
}))
