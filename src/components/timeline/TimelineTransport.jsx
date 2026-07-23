/**
 * TimelineTransport.jsx
 * Bottom transport bar: play/pause/step buttons, timecode, zoom slider.
 */
import React from 'react'
import useStore from '../../store/useStore'

const formatTime = (t) => {
    const h = Math.floor(t / 3600).toString().padStart(2, '0')
    const m = Math.floor((t % 3600) / 60).toString().padStart(2, '0')
    const s = Math.floor(t % 60).toString().padStart(2, '0')
    const f = Math.floor((t % 1) * 30).toString().padStart(2, '0')
    return `${h}:${m}:${s}:${f}`
}

export default function TimelineTransport({ activeComp }) {
    const isPlaying     = useStore(s => s.isPlaying)
    const setIsPlaying  = useStore(s => s.setIsPlaying)
    const currentTime   = useStore(s => s.currentTime)
    const setCurrentTime = useStore(s => s.setCurrentTime)
    const zoom          = useStore(s => s.zoom)
    const setZoom       = useStore(s => s.setZoom)
    const accentColor   = useStore(s => s.accentColor)

    const fps = activeComp?.fps || 30
    const frame = 1 / fps

    return (
        <div className="h-8 bg-ae-surface border-t border-ae-border flex items-center px-3 gap-1.5 shrink-0 relative z-20 select-none">

            {/* Transport buttons */}
            <div className="flex items-center gap-0.5">
                <button
                    title="Go to Start (Home)"
                    className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => setCurrentTime(0)}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" /></svg>
                </button>
                <button
                    title="Previous Frame (Page Up)"
                    className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => activeComp && setCurrentTime(Math.max(0, currentTime - frame))}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z" /></svg>
                </button>
                <button
                    id="timeline-play-btn"
                    title="Play / Pause (Space)"
                    className="w-7 h-7 flex items-center justify-center rounded-full border text-white hover:brightness-110 transition-all shadow-sm"
                    style={{ backgroundColor: accentColor, borderColor: accentColor }}
                    onClick={() => setIsPlaying(!isPlaying)}
                >
                    {isPlaying
                        ? <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" /></svg>
                        : <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                    }
                </button>
                <button
                    title="Next Frame (Page Down)"
                    className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => activeComp && setCurrentTime(Math.min(activeComp.duration, currentTime + frame))}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6 1.41-1.41z" /></svg>
                </button>
                <button
                    title="Go to End (End)"
                    className="w-6 h-6 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => activeComp && setCurrentTime(activeComp.duration)}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" /></svg>
                </button>
            </div>

            <div className="w-px h-4 bg-ae-border mx-1 shrink-0" />

            {/* Timecode */}
            <div className="flex items-center gap-1 font-mono text-[11px]">
                <span className="text-ae-text tabular-nums tracking-wide">{formatTime(currentTime)}</span>
                <span className="text-ae-muted/50">/</span>
                <span className="text-ae-muted tabular-nums">{activeComp ? formatTime(activeComp.duration) : '00:00:00:00'}</span>
            </div>

            <div className="w-px h-4 bg-ae-border mx-1 shrink-0" />
            {activeComp && <span className="text-[10px] text-ae-muted/60 border border-ae-border/50 rounded px-1.5 py-px select-none">{fps} fps</span>}

            <div className="flex-1" />

            {/* Zoom slider */}
            <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-ae-muted/60 tabular-nums w-8 text-right">{zoom}px</span>
                <button
                    className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => setZoom(Math.max(10, zoom - 50))}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13H5v-2h14v2z" /></svg>
                </button>
                <input
                    type="range" min="10" max="3000" value={zoom}
                    onChange={e => setZoom(Number(e.target.value))}
                    className="w-24 h-1"
                    style={{ accentColor }}
                />
                <button
                    className="w-5 h-5 flex items-center justify-center rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => setZoom(Math.min(3000, zoom + 50))}
                >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" /></svg>
                </button>
                <button
                    className="ml-1 text-[10px] px-1.5 py-px border border-ae-border/50 rounded text-ae-muted hover:text-white hover:bg-ae-hover transition-colors"
                    onClick={() => setZoom(100)}
                    title="Reset zoom"
                >Fit</button>
            </div>
        </div>
    )
}
