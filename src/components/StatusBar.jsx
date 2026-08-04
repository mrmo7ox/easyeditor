import React, { useEffect, useState } from 'react'
import useStore from '../store/useStore'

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

  const [, setTick] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => setTick(t => t + 1), 5000)
    return () => clearInterval(timer)
  }, [])

  const formatTime = (t) => {
    const h = Math.floor(t / 3600).toString().padStart(2, '0');
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0');
    const s = Math.floor(t % 60).toString().padStart(2, '0');
    const f = Math.floor((t % 1) * 30).toString().padStart(2, '0');
    return `${h}:${m}:${s}:${f}`;
  }

  return (
    <footer className="h-6 bg-ae-surface border-t border-ae-border flex items-center px-3 text-2xs text-ae-muted shrink-0">
      <div className="flex items-center gap-1.5">
        <div className="w-2 h-2 rounded-full bg-ae-green"></div>
        <span>{statusMessage}</span>
      </div>

      <div className="mx-4 flex items-center">
        {hasUnsavedChanges ? (
          <div className="flex items-center gap-1.5 text-amber-400 font-medium" title="You have unsaved changes">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
            <span>Unsaved changes</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-ae-muted" title="All changes saved to local storage">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>{getRelativeSavedTime(lastSavedAt)}</span>
          </div>
        )}
      </div>

      <div className="flex-1"></div>
      <div className="flex items-center gap-4">
        <span>Frame Render: 16ms</span>
        <span>{Math.round(zoom * 100)}%</span>
        <span>30 fps</span>
        <span>1920 x 1080</span>
        <span className="font-mono">{formatTime(currentTime)}</span>
      </div>
    </footer>
  )
}