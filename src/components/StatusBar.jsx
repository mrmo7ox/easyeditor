import React from 'react'
import useStore from '../store/useStore'

export default function StatusBar() {
  const statusMessage = useStore(state => state.statusMessage)
  const currentTime = useStore(state => state.currentTime)
  const zoom = useStore(state => state.zoom)
  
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
        <div className="flex-1"></div>
        <div className="flex items-center gap-4">
            <span>Frame Render: 16ms</span>
            <span>{Math.round(zoom * 100)}%</span>
            <span>30 fps</span>
            <span>1920 × 1080</span>
            <span className="font-mono">{formatTime(currentTime)}</span>
        </div>
    </footer>
  )
}
