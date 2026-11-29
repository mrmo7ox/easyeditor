/**
 * TimelineRuler.jsx
 * Renders the top time ruler, composition markers, and the work-area overlay bar.
 */
import React, { useRef, useEffect } from 'react'
import useStore from '../../store/useStore'
import { Tag, Trash2 } from 'lucide-react'
import { audioBufferCache } from './AudioWaveform'

function MasterWaveformStrip({ activeComp, zoom }) {
    const canvasRef = useRef(null)
    const assets = useStore(state => state.assets)

    useEffect(() => {
        if (!activeComp || !canvasRef.current) return

        const hasSolo = activeComp.tracks?.some(t => t.solo === true)
        const activeTracks = activeComp.tracks?.filter(t => t.audioEnabled !== false && !t.muted && (!hasSolo || t.solo))
        
        const audioClips = []
        activeTracks?.forEach(t => {
            t.clips?.forEach(c => {
                const asset = assets.find(a => a.id === c.assetId)
                if (asset && (asset.type === 'audio' || asset.type === 'video') && asset.url) {
                    audioClips.push({ clip: c, asset })
                }
            })
        })

        const width = activeComp.duration * zoom
        const height = 12
        const canvas = canvasRef.current
        canvas.width = width * (window.devicePixelRatio || 1)
        canvas.height = height * (window.devicePixelRatio || 1)

        const ctx = canvas.getContext('2d')
        ctx.scale(window.devicePixelRatio || 1, window.devicePixelRatio || 1)
        ctx.clearRect(0, 0, width, height)

        ctx.fillStyle = 'rgba(255, 255, 255, 0.15)'
        ctx.fillRect(0, height / 2, width, 1)

        audioClips.forEach(({ clip, asset }) => {
            const cached = audioBufferCache.get(asset.url)
            if (!cached) return

            const { data, samplesPerSecond } = cached
            const clipStartPx = clip.start * zoom
            const clipWidthPx = clip.duration * zoom
            const startSampleIndex = Math.floor((clip.sourceOffset || 0) * samplesPerSecond)
            const samplesPerPixel = (1 / zoom) * samplesPerSecond

            ctx.fillStyle = 'rgba(255, 180, 0, 0.75)'

            for (let px = 0; px < clipWidthPx; px++) {
                const startIdx = Math.floor(startSampleIndex + px * samplesPerPixel)
                let endIdx = Math.floor(startSampleIndex + (px + 1) * samplesPerPixel)
                if (endIdx === startIdx) endIdx = startIdx + 1

                let peak = 0
                for (let j = startIdx; j < endIdx; j++) {
                    if (j >= 0 && j < data.length && data[j] > peak) {
                        peak = data[j]
                    }
                }

                if (peak > 0) {
                    const h = Math.max(1, (peak * height) / 2)
                    const x = clipStartPx + px
                    ctx.fillRect(x, height / 2 - h, 1, h * 2)
                }
            }
        })
    }, [activeComp, zoom, assets])

    if (!activeComp) return null

    return (
        <canvas
            ref={canvasRef}
            className="w-full h-3 pointer-events-none opacity-90 border-t border-b border-ae-border/30 bg-black/40"
            style={{ width: `${activeComp.duration * zoom}px` }}
        />
    )
}

const formatRulerLabel = (t, showFrames, fps) => {
    const EPSILON = 0.001
    if (Math.abs(t) < EPSILON) return '0s'
    if (showFrames && Math.abs(t % 1) > EPSILON) {
        const s = Math.floor(t)
        const f = Math.round((t % 1) * fps).toString().padStart(2, "0")
        if (s > 0) return `${s}s ${f}f`
        return `${f}f`
    }
    if (t >= 60 && Math.abs(t % 60) < EPSILON) return `${Math.floor(t / 60).toString().padStart(2, '0')}m`
    const m = Math.floor(t / 60)
    const s = Math.floor(t % 60).toString().padStart(2, '0')
    if (m > 0) return s === '00' ? `${m.toString().padStart(2, '0')}m` : `${m.toString().padStart(2, '0')}m ${s}s`
    return `${s}s`
}

const MIN_LABEL_SPACING_PX = 70
const SECOND_INTERVALS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]

const pickRulerIntervals = (zoom, fps) => {
    const frameDuration = 1 / fps
    const frameSteps = [1, 2, 5, 10].filter(n => n < fps / 2)
    for (const frames of frameSteps) {
        if (frames * frameDuration * zoom >= MIN_LABEL_SPACING_PX) {
            return { majorInterval: frames * frameDuration, minorInterval: frameDuration, showFrames: true }
        }
    }
    const majorInterval = SECOND_INTERVALS.find(s => s * zoom >= MIN_LABEL_SPACING_PX) || SECOND_INTERVALS[SECOND_INTERVALS.length - 1]
    const subdivisions = majorInterval === 0.5 ? 5 : majorInterval <= 2 ? 4 : 5
    const minorInterval = Math.max(frameDuration, majorInterval / subdivisions)
    return { majorInterval, minorInterval, showFrames: majorInterval < 1 }
}

export default function TimelineRuler({
    activeComp, zoom, scrollLeft, rulerRef, trackAreaWidth,
    handleRulerMouseDown, handleWorkAreaInteraction
}) {
    const accentColor = useStore(s => s.accentColor)
    const workArea    = useStore(s => s.workArea)

    const renderTicks = () => {
        if (!activeComp) return null
        const fps = activeComp.fps || 30
        const { majorInterval, minorInterval, showFrames } = pickRulerIntervals(zoom, fps)

        const ticks = []
        const visibleStart = scrollLeft / zoom
        const visibleEnd   = visibleStart + (trackAreaWidth / zoom)
        const firstMinor   = Math.max(0, Math.floor(visibleStart / minorInterval))
        const lastMinor    = Math.floor(Math.min(activeComp.duration, visibleEnd + majorInterval) / minorInterval + 1e-6)
        const minorsPerMajor = Math.round(majorInterval / minorInterval)

        for (let i = firstMinor; i <= lastMinor; i++) {
            const t = i * minorInterval
            const leftPx = t * zoom
            if (i % minorsPerMajor === 0) {
                ticks.push(
                    <React.Fragment key={i}>
                        <span className="absolute top-0 pl-1 leading-none whitespace-nowrap select-none font-mono text-ae-text/80" style={{ left: `${leftPx}px` }}>
                            {formatRulerLabel(t, showFrames, fps)}
                        </span>
                        <div className="absolute bottom-0 w-px bg-ae-muted" style={{ left: `${leftPx}px`, height: '6px' }} />
                    </React.Fragment>
                )
            } else {
                ticks.push(
                    <div key={i} className="absolute bottom-0 w-px bg-ae-muted/50" style={{ left: `${leftPx}px`, height: '3px' }} />
                )
            }
        }
        return ticks
    }

    const renderMarkers = () => {
        if (!activeComp || !activeComp.markers || activeComp.markers.length === 0) return null
        return activeComp.markers.map(marker => {
            const leftPx = marker.time * zoom
            return (
                <div
                    key={marker.id}
                    className="absolute top-0 bottom-0 z-30 flex flex-col items-center group/marker cursor-pointer pointer-events-auto"
                    style={{ left: `${leftPx}px`, transform: 'translateX(-50%)' }}
                    title={`${marker.label} (${marker.time.toFixed(2)}s)`}
                    onClick={(e) => e.stopPropagation()}
                    onContextMenu={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        useStore.getState().setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            options: [
                                {
                                    label: `Remove "${marker.label}"`,
                                    icon: <Trash2 size={14} className="text-red-400" />,
                                    onClick: () => useStore.getState().removeMarker(marker.id)
                                }
                            ]
                        })
                    }}
                >
                    <div className="bg-cyan-500 text-black font-bold text-[8px] px-1 py-0.2 rounded-sm shadow flex items-center gap-0.5 border border-cyan-300 pointer-events-auto hover:bg-cyan-300 transition-colors">
                        <Tag size={8} className="fill-current" />
                        <span>{marker.label}</span>
                    </div>
                    <div className="w-px flex-1 bg-cyan-400/80 pointer-events-none" />
                </div>
            )
        })
    }

    const renderWorkArea = () => {
        if (!activeComp) return null
        const wStart = Math.min(workArea[0], activeComp.duration)
        const wEnd   = Math.max(wStart + 0.1, Math.min(workArea[1] > 0 ? workArea[1] : activeComp.duration, activeComp.duration))
        return (
            <div className="h-2 w-full relative border-t border-ae-border/50 bg-black/20">
                <div
                    className="absolute top-0 bottom-0 bg-[#555555] border-x border-[#333333] cursor-grab active:cursor-grabbing hover:bg-[#666666] transition-colors"
                    style={{ left: `${wStart * zoom}px`, width: `${(wEnd - wStart) * zoom}px` }}
                    onMouseDown={(e) => handleWorkAreaInteraction(e, 'move')}
                >
                    <div className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize hover:brightness-125" style={{ transform: 'translateX(-100%)' }} onMouseDown={(e) => handleWorkAreaInteraction(e, 'start')}>
                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M0 0H8V2H2V8H0V0Z" fill={accentColor} /></svg>
                    </div>
                    <div className="absolute top-0 bottom-0 right-0 w-2 cursor-ew-resize hover:brightness-125" style={{ transform: 'translateX(100%)' }} onMouseDown={(e) => handleWorkAreaInteraction(e, 'end')}>
                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M8 0H0V2H6V8H8V0Z" fill={accentColor} /></svg>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="flex-1 overflow-hidden" ref={rulerRef}>
            <div
                className="h-full relative min-w-full flex flex-col"
                style={{ width: `${activeComp ? activeComp.duration * zoom : 0}px` }}
            >
                <div
                    className="flex-1 w-full relative flex text-2xs text-ae-muted cursor-ew-resize overflow-visible"
                    style={{ fontSize: '9px' }}
                    onMouseDown={(e) => {
                        if (e.shiftKey || e.altKey) {
                            e.stopPropagation()
                            if (!rulerRef.current) return
                            const rect = rulerRef.current.getBoundingClientRect()
                            const clickX = e.clientX - rect.left + rulerRef.current.scrollLeft
                            const clickTime = Math.max(0, clickX / zoom)
                            useStore.getState().addMarker(clickTime)
                            return
                        }
                        handleRulerMouseDown(e)
                    }}
                    onContextMenu={(e) => {
                        e.preventDefault()
                        if (!rulerRef.current) return
                        const rect = rulerRef.current.getBoundingClientRect()
                        const clickX = e.clientX - rect.left + rulerRef.current.scrollLeft
                        const clickTime = Math.max(0, clickX / zoom)
                        useStore.getState().setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            options: [
                                {
                                    label: `Add Marker at ${clickTime.toFixed(2)}s`,
                                    icon: <Tag size={14} className="text-cyan-400" />,
                                    onClick: () => useStore.getState().addMarker(clickTime)
                                }
                            ]
                        })
                    }}
                >
                    {renderTicks()}
                    {renderMarkers()}
                </div>
                <MasterWaveformStrip activeComp={activeComp} zoom={zoom} />
                {renderWorkArea()}
            </div>
        </div>
    )
}
