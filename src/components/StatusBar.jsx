import React, { useEffect, useState } from 'react'
import useStore from '../store/useStore'
import { getProjectSaveLocation } from '../store/storage'
import useAverageFrameTime from '../hooks/useAverageFrameTime'

function getRelativeSavedTime(lastSavedAt) {
    if (!lastSavedAt) return 'Saved'
    const diffSec = Math.max(0, Math.floor((Date.now() - lastSavedAt) / 1000))
    if (diffSec < 5) return 'Saved just now'
    if (diffSec < 60) return `Saved ${diffSec}s ago`
    const diffMin = Math.floor(diffSec / 60)
    if (diffMin < 60) return `Saved ${diffMin}m ago`
    const diffHr = Math.floor(diffMin / 60)
    return `Saved ${diffHr}h ago`
}

export default function StatusBar() {
  const statusMessage = useStore(state => state.statusMessage)
  const currentTime = useStore(state => state.currentTime)
  const zoom = useStore(state => state.zoom)
  const hasUnsavedChanges = useStore(state => state.hasUnsavedChanges)
  const lastSavedAt = useStore(state => state.lastSavedAt)
  const saveError = useStore(state => state.saveError)
  const activeComp = useStore(state => state.getActiveComposition())
  const projectId = useStore(state => state.projectId)
  const frameTime = useAverageFrameTime()

  const [, setTick] = useState(0)
  const [saveLocation, setSaveLocation] = useState(null)

  useEffect(() => {
    let cancelled = false
    getProjectSaveLocation(projectId)
      .then(location => { if (!cancelled) setSaveLocation(location) })
      .catch(() => { if (!cancelled) setSaveLocation(null) })
    return () => { cancelled = true }
  }, [projectId])

  useEffect(() => {
    const timer = setInterval(() => setTick(t => t + 1), 5000)
    return () => clearInterval(timer)
  }, [])

  const compFps = activeComp?.fps || 30
  const compWidth = activeComp?.width || 1920
  const compHeight = activeComp?.height || 1080

  const formatTime = (t) => {
    const h = Math.floor(t / 3600).toString().padStart(2, '0');
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0');
    const s = Math.floor(t % 60).toString().padStart(2, '0');
    const f = Math.floor((t % 1) * compFps).toString().padStart(2, '0');
    return `${h}:${m}:${s}:${f}`;
  }

  return (
    <footer className="h-6 bg-ae-surface border-t border-ae-border flex items-center px-3 text-2xs text-ae-muted shrink-0">
      <div className="flex items-center gap-1.5">
        <div className="w-2 h-2 rounded-full bg-ae-green"></div>
        <span>{statusMessage}</span>
      </div>

      <div className="mx-4 flex items-center">
        {saveError ? (
          <div className="flex items-center gap-1.5 text-red-400 font-medium" title="Autosave failed — your changes may be lost if you close this tab">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            <span>Save failed</span>
          </div>
        ) : hasUnsavedChanges ? (
          <div className="flex items-center gap-1.5 text-amber-400 font-medium" title="You have unsaved changes">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            <span>Unsaved changes</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-ae-muted" title={saveLocation ? `All changes saved to ${saveLocation}` : 'All changes saved to local storage'}>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>{getRelativeSavedTime(lastSavedAt)}</span>
          </div>
        )}
      </div>

      <div className="flex-1"></div>
      <div className="flex items-center gap-4">
        <span title="Average time to draw one preview frame">Frame Render: {frameTime === null ? '--' : `${Math.round(frameTime)}ms`}</span>
        <span>{Math.round(zoom * 100)}%</span>
        <span>{compFps} fps</span>
        <span>{compWidth} x {compHeight}</span>
        <span className="font-mono">{formatTime(currentTime)}</span>
      </div>
    </footer>
  )
}